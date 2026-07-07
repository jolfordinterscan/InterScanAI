from pathlib import Path
from typing import List
import shutil
import uuid

import chromadb
import ollama
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pypdf import PdfReader


BASE_DIR = Path(__file__).resolve().parent.parent
UPLOAD_DIR = BASE_DIR / "documents" / "uploads"
CHROMA_DIR = BASE_DIR / "knowledge" / "chroma"

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
CHROMA_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title="InterScanAI API",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

chroma_client = chromadb.PersistentClient(path=str(CHROMA_DIR))
collection = chroma_client.get_or_create_collection(name="interscanai_knowledge")


class ChatRequest(BaseModel):
    message: str
    model: str = "qwen2.5:7b"


class ChatResponse(BaseModel):
    model: str
    message: str
    response: str
    sources: List[dict] = []


def chunk_text(text: str, chunk_size: int = 1200, overlap: int = 200) -> List[str]:
    clean_text = " ".join(text.split())
    chunks = []

    start = 0
    while start < len(clean_text):
        end = start + chunk_size
        chunk = clean_text[start:end]

        if chunk.strip():
            chunks.append(chunk.strip())

        start += chunk_size - overlap

    return chunks


def read_pdf_text(path: Path) -> List[dict]:
    reader = PdfReader(str(path))
    pages = []

    for index, page in enumerate(reader.pages):
        text = page.extract_text() or ""
        if text.strip():
            pages.append(
                {
                    "page": index + 1,
                    "text": text,
                }
            )

    return pages


def get_relevant_context(question: str, limit: int = 5) -> dict:
    if collection.count() == 0:
        return {"context": "", "sources": []}

    results = collection.query(
        query_texts=[question],
        n_results=limit,
    )

    documents = results.get("documents", [[]])[0]
    metadatas = results.get("metadatas", [[]])[0]

    context_blocks = []
    sources = []

    for doc, meta in zip(documents, metadatas):
        source_name = meta.get("source", "Unknown document")
        page = meta.get("page", "Unknown page")

        context_blocks.append(f"Source: {source_name}, Page: {page}\n{doc}")
        sources.append(
            {
                "source": source_name,
                "page": page,
            }
        )

    return {
        "context": "\n\n---\n\n".join(context_blocks),
        "sources": sources,
    }


@app.get("/")
def root():
    return {
        "name": "InterScanAI API",
        "status": "online",
        "version": "0.2.0",
        "knowledge_chunks": collection.count(),
    }


@app.post("/api/chat", response_model=ChatResponse)
def chat(request: ChatRequest):
    knowledge = get_relevant_context(request.message)

    if knowledge["context"]:
        system_prompt = f"""
You are InterScanAI, the official AI Copilot for JetStream.

Your primary job is to answer ONLY from the uploaded JetStream knowledge when it is available.

Rules:
- Always use the uploaded documentation first.
- Never answer from general OCR knowledge if the uploaded documentation contains relevant information.
- If the documentation is incomplete, clearly say what it does and does not cover.
- Do not mention ABBYY, Adobe, Google Drive, or other OCR products unless they appear in the uploaded documentation.
- End your answer with a "Sources" section listing the document names and page numbers.

JetStream Knowledge:
{knowledge["context"]}
"""
    else:
        system_prompt = """
You are InterScanAI, the AI Copilot for JetStream.

No uploaded JetStream documentation was found for this question.

Tell the user that no matching JetStream documentation exists, then provide a brief general answer if appropriate.
"""
    response = ollama.chat(
        model=request.model,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": request.message},
        ],
    )

    answer = response["message"]["content"]

    return ChatResponse(
        model=request.model,
        message=request.message,
        response=answer,
        sources=knowledge["sources"],
    )


@app.post("/api/upload")
async def upload_document(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided.")

    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported right now.")

    safe_name = Path(file.filename).name
    saved_path = UPLOAD_DIR / safe_name

    with saved_path.open("wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    pages = read_pdf_text(saved_path)

    if not pages:
        raise HTTPException(status_code=400, detail="No readable text found in this PDF.")

    ids = []
    docs = []
    metadatas = []

    for page in pages:
        chunks = chunk_text(page["text"])

        for chunk_index, chunk in enumerate(chunks):
            ids.append(str(uuid.uuid4()))
            docs.append(chunk)
            metadatas.append(
                {
                    "source": safe_name,
                    "page": page["page"],
                    "chunk": chunk_index + 1,
                }
            )

    collection.add(
        ids=ids,
        documents=docs,
        metadatas=metadatas,
    )

    return {
        "message": "Document uploaded and indexed successfully.",
        "filename": safe_name,
        "pages_indexed": len(pages),
        "chunks_created": len(docs),
        "total_knowledge_chunks": collection.count(),
    }


@app.get("/api/documents")
def list_documents():
    results = collection.get(include=["metadatas"])

    documents = {}

    for meta in results.get("metadatas", []):
        source = meta.get("source", "Unknown")
        page = meta.get("page", 0)

        if source not in documents:
            documents[source] = {
                "filename": source,
                "pages": set(),
                "chunks": 0,
            }

        documents[source]["pages"].add(page)
        documents[source]["chunks"] += 1

    library = []

    for item in documents.values():
        library.append(
            {
                "filename": item["filename"],
                "pages": len(item["pages"]),
                "chunks": item["chunks"],
            }
        )

    return {
        "documents": library,
        "total_documents": len(library),
        "total_chunks": collection.count(),
    }


@app.get("/api/search")
def search_knowledge(q: str):
    if not q.strip():
        raise HTTPException(status_code=400, detail="Search query is required.")

    knowledge = get_relevant_context(q)

    return {
        "query": q,
        "sources": knowledge["sources"],
        "context": knowledge["context"],
    }
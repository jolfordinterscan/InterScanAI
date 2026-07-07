import { useEffect, useState } from 'react'
import './App.css'

type Workspace =
  | 'home'
  | 'assistant'
  | 'knowledge'
  | 'logs'
  | 'demo'
  | 'settings'

type ChatResponse = {
  model: string
  message: string
  response: string
  sources?: Source[]
}

type Source = {
  source: string
  page: number | string
}

type ChatMessage = {
  role: 'user' | 'assistant'
  text: string
  sources?: Source[]
}

type DocumentItem = {
  filename: string
  pages: number
  chunks: number
}

type DocumentsResponse = {
  documents: DocumentItem[]
  total_documents: number
  total_chunks: number
}

const API_BASE = 'http://127.0.0.1:8001'
const CHAT_URL = `${API_BASE}/api/chat`
const UPLOAD_URL = `${API_BASE}/api/upload`
const DOCUMENTS_URL = `${API_BASE}/api/documents`

const suggestedPrompts = [
  'Explain OCR like I am demoing JetStream to a customer.',
  'Write a simple JetStream demo talk track.',
  'Explain how AI classification helps JetStream.',
  'Compare JetStream to ABBYY in simple terms.',
]

function App() {
  const [workspace, setWorkspace] = useState<Workspace>('home')
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'Welcome to InterScanAI. Upload JetStream documents in Knowledge Manager, then ask me questions from that knowledge.',
    },
  ])

  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [totalChunks, setTotalChunks] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadStatus, setUploadStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    loadDocuments()
  }, [])

  async function loadDocuments() {
    try {
      const res = await fetch(DOCUMENTS_URL)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const data: DocumentsResponse = await res.json()
      setDocuments(data.documents)
      setTotalChunks(data.total_chunks)
    } catch {
      setDocuments([])
      setTotalChunks(0)
    }
  }

  async function uploadDocument(file: File) {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadStatus('Only PDF files are supported right now.')
      return
    }

    setError('')
    setUploadStatus(`Uploading ${file.name}...`)
    setIsUploading(true)

    try {
      const formData = new FormData()
      formData.append('file', file)

      const res = await fetch(UPLOAD_URL, {
        method: 'POST',
        body: formData,
      })

      if (!res.ok) {
        const detail = await res.json().catch(() => null)
        throw new Error(detail?.detail || `HTTP ${res.status}`)
      }

      const data = await res.json()
      setUploadStatus(
        `✅ Indexed ${data.filename}: ${data.pages_indexed} pages, ${data.chunks_created} knowledge chunks.`
      )

      await loadDocuments()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unknown upload error'
      setUploadStatus(`Upload failed: ${msg}`)
    } finally {
      setIsUploading(false)
    }
  }

  async function askInterScanAI(promptOverride?: string) {
    const prompt = promptOverride || message

    if (!prompt.trim()) {
      setError('Enter a question first.')
      return
    }

    setWorkspace('assistant')
    setError('')
    setIsLoading(true)
    setMessage('')

    setMessages((current) => [
      ...current,
      { role: 'user', text: prompt },
      { role: 'assistant', text: 'Thinking...' },
    ])

    try {
      const res = await fetch(CHAT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: prompt, model: 'qwen2.5:7b' }),
      })

      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const data: ChatResponse = await res.json()

      setMessages((current) => [
        ...current.slice(0, -1),
        {
          role: 'assistant',
          text: data.response,
          sources: data.sources || [],
        },
      ])
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unknown error'
      setError(`Could not reach backend: ${msg}`)

      setMessages((current) => [
        ...current.slice(0, -1),
        { role: 'assistant', text: 'I could not reach the InterScanAI backend.' },
      ])
    } finally {
      setIsLoading(false)
    }
  }

  function renderKnowledgeManager() {
    return (
      <section className="knowledge-screen">
        <div className="workspace-header">
          <div>
            <div className="eyebrow">Teach InterScanAI</div>
            <h2>Knowledge Manager</h2>
            <p>
              Upload JetStream PDFs so InterScanAI can answer from your documentation instead of guessing.
            </p>
          </div>
          <button className="secondary-button" onClick={loadDocuments}>
            Refresh Library
          </button>
        </div>

        <div className="knowledge-grid">
          <label className={`upload-zone ${isUploading ? 'disabled' : ''}`}>
            <input
              type="file"
              accept="application/pdf"
              disabled={isUploading}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) uploadDocument(file)
                e.currentTarget.value = ''
              }}
            />

            <div className="upload-icon">📄</div>
            <h3>Upload JetStream PDF</h3>
            <p>Click here and choose a PDF manual, guide, FAQ, or release note.</p>
            <span>{isUploading ? 'Indexing...' : 'Browse Files'}</span>
          </label>

          <div className="stats-card">
            <h3>Knowledge Stats</h3>
            <div className="stat-row">
              <span>Documents</span>
              <strong>{documents.length}</strong>
            </div>
            <div className="stat-row">
              <span>Knowledge Chunks</span>
              <strong>{totalChunks}</strong>
            </div>
            <div className="stat-row">
              <span>Status</span>
              <strong>{totalChunks > 0 ? 'Ready' : 'Empty'}</strong>
            </div>
          </div>
        </div>

        {uploadStatus && <div className="upload-status">{uploadStatus}</div>}

        <div className="library-card">
          <div className="library-header">
            <h3>Knowledge Library</h3>
            <span>{documents.length} document(s)</span>
          </div>

          {documents.length === 0 ? (
            <div className="empty-library">
              No documents indexed yet. Upload a JetStream PDF to start building the brain.
            </div>
          ) : (
            <div className="document-list">
              {documents.map((doc) => (
                <div className="document-row" key={doc.filename}>
                  <div>
                    <strong>{doc.filename}</strong>
                    <p>{doc.pages} page(s) indexed</p>
                  </div>
                  <span>{doc.chunks} chunks</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    )
  }

  function renderWorkspace() {
    if (workspace === 'home') {
      return (
        <section className="home-screen">
          <div className="welcome-card">
            <div className="eyebrow">The AI Copilot for JetStream</div>
            <h1>Welcome to InterScanAI</h1>
            <p>
              Ask about JetStream, teach the AI with documentation, prepare demos,
              and build a private product brain for Interscan.
            </p>
          </div>

          <div className="module-grid">
            <button className="module-card" onClick={() => setWorkspace('assistant')}>
              <span>💬</span>
              <h3>Ask About JetStream</h3>
              <p>Get customer-ready answers, technical explanations, and workflow guidance.</p>
            </button>

            <button className="module-card" onClick={() => setWorkspace('knowledge')}>
              <span>📚</span>
              <h3>Knowledge Manager</h3>
              <p>Upload manuals, release notes, FAQs, and training content.</p>
            </button>

            <button className="module-card" onClick={() => setWorkspace('logs')}>
              <span>🔍</span>
              <h3>Analyze Logs</h3>
              <p>Upload JetStream logs and get plain-English troubleshooting guidance.</p>
            </button>

            <button className="module-card" onClick={() => setWorkspace('demo')}>
              <span>🎤</span>
              <h3>Demo Studio</h3>
              <p>Create demo talk tracks, objection handling, and follow-up emails.</p>
            </button>

            <button className="module-card" onClick={() => setWorkspace('settings')}>
              <span>⚙️</span>
              <h3>AI Settings</h3>
              <p>Manage local models, private mode, and knowledge sources.</p>
            </button>
          </div>
        </section>
      )
    }

    if (workspace === 'knowledge') {
      return renderKnowledgeManager()
    }

    if (workspace === 'assistant') {
      return (
        <>
          <section className="suggestions">
            {suggestedPrompts.map((prompt) => (
              <button
                key={prompt}
                className="suggestion"
                onClick={() => askInterScanAI(prompt)}
                disabled={isLoading}
              >
                {prompt}
              </button>
            ))}
          </section>

          <section className="chat-window">
            {messages.map((item, index) => (
              <div key={index} className={`message ${item.role}`}>
                <div className="message-label">
                  {item.role === 'user' ? 'Jeremy' : 'InterScanAI'}
                </div>
                <div className="message-bubble">
                  {item.text}

                  {item.sources && item.sources.length > 0 && (
                    <div className="sources">
                      <strong>Sources</strong>
                      {item.sources.map((source, sourceIndex) => (
                        <div key={`${source.source}-${source.page}-${sourceIndex}`}>
                          📄 {source.source} — Page {source.page}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>

          {error && <div className="error-box">{error}</div>}

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault()
              askInterScanAI()
            }}
          >
            <textarea
              rows={2}
              value={message}
              placeholder="Ask InterScanAI anything about JetStream..."
              onChange={(e) => setMessage(e.target.value)}
            />
            <button type="submit" disabled={isLoading}>
              {isLoading ? 'Thinking...' : 'Send'}
            </button>
          </form>
        </>
      )
    }

    const titles: Record<Workspace, string> = {
      home: 'Home',
      assistant: 'AI Assistant',
      knowledge: 'Knowledge Manager',
      logs: 'Log Analyzer',
      demo: 'Demo Studio',
      settings: 'AI Settings',
    }

    return (
      <section className="placeholder-screen">
        <div className="placeholder-icon">
          {workspace === 'logs' && '🔍'}
          {workspace === 'demo' && '🎤'}
          {workspace === 'settings' && '⚙️'}
        </div>
        <h2>{titles[workspace]}</h2>
        <p>This workspace is ready. We’ll wire up the real JetStream functionality next.</p>
      </section>
    )
  }

  return (
    <main className="app-layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">IA</div>
          <div>
            <div className="brand-name">InterScanAI</div>
            <div className="brand-subtitle">AI Copilot for JetStream</div>
          </div>
        </div>

        <nav className="nav-list">
          <button className={`nav-item ${workspace === 'home' ? 'active' : ''}`} onClick={() => setWorkspace('home')}>🏠 Home</button>
          <button className={`nav-item ${workspace === 'assistant' ? 'active' : ''}`} onClick={() => setWorkspace('assistant')}>💬 AI Assistant</button>
          <button className={`nav-item ${workspace === 'knowledge' ? 'active' : ''}`} onClick={() => setWorkspace('knowledge')}>📚 Knowledge Manager</button>
          <button className={`nav-item ${workspace === 'logs' ? 'active' : ''}`} onClick={() => setWorkspace('logs')}>🔍 Log Analyzer</button>
          <button className={`nav-item ${workspace === 'demo' ? 'active' : ''}`} onClick={() => setWorkspace('demo')}>🎤 Demo Studio</button>
          <button className={`nav-item ${workspace === 'settings' ? 'active' : ''}`} onClick={() => setWorkspace('settings')}>⚙️ Settings</button>
        </nav>

        <div className="system-card">
          <div className="system-title">System Status</div>
          <div>🟢 Local AI Online</div>
          <div>🤖 Qwen 2.5 7B</div>
          <div>📚 {documents.length} Document(s)</div>
          <div>🧠 {totalChunks} Knowledge Chunks</div>
          <div>🔒 Private Mode</div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div>
            <div className="eyebrow">Enterprise AI for JetStream</div>
            <h1>InterScanAI Command Center</h1>
          </div>
          <div className="pill">Local LLM</div>
        </header>

        {renderWorkspace()}
      </section>
    </main>
  )
}

export default App
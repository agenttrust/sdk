const BASE_URL = 'https://agenttrust.ai/api'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AgentTrustConfig {
  apiKey: string
  baseUrl?: string
}

export type RiskLevel = 'low' | 'medium' | 'high'
export type SuggestedMode = 'allow_execute' | 'draft_only' | 'require_human' | 'block'
export type Channel = 'email' | 'chat' | 'api'
export type Severity = 'low' | 'medium' | 'high'

export interface CustomKeyword {
  keyword: string
  severity: Severity
}

export interface LLMReview {
  risk_assessment: string
  confidence: number
  recommendation: string
  excerpts: string[]
}

export interface InjectionGuardOptions {
  /** Capabilities the downstream agent may execute */
  capabilities: string[]
  /** Source channel context */
  channel?: Channel
  /** Enable additional LLM-based risk assessment */
  use_llm_review?: boolean
  /** Terms that suppress matching trigger detection */
  exclusions?: string[]
  /** User-defined keyword triggers */
  custom_keywords?: CustomKeyword[]
}

export interface InjectionGuardResult {
  risk_level: RiskLevel
  suggested_mode: SuggestedMode
  triggers: string[]
  trigger_excerpts: Record<string, string[]>
  mitigations: string[]
  ruleset_version: string
  llm_review?: LLMReview
  /** Convenience: true when suggested_mode is 'block' */
  blocked: boolean
  /** Convenience: true when human review is recommended */
  requiresHuman: boolean
}

export interface IssueOptions {
  preset?: 'standard' | 'draft_only' | 'strict' | 'minimal'
  /** Time-to-live in seconds (default: 86400 = 24h) */
  ttl_seconds?: number
  payload?: {
    /** High-level purpose of the outbound interaction */
    intent?: string
    /** Human-readable message for the receiver */
    message?: string
    [key: string]: unknown
  }
}

export interface TrustCode {
  code: string
  expires_at: string
  verify_url: string
  badge_html: string
}

export interface VerifyResult {
  verified: boolean
  issuer_org_id: string
  issuer_agent_id: string
  preset: string
  email_verified: boolean
  risk_level: RiskLevel
  allowlisted: boolean
  payload: Record<string, unknown>
}

// ─── AgentTrust Client ────────────────────────────────────────────────────────

export class AgentTrust {
  private apiKey: string
  private baseUrl: string

  constructor(config: AgentTrustConfig) {
    if (!config.apiKey) throw new Error('[AgentTrust] apiKey is required')
    this.apiKey = config.apiKey
    this.baseUrl = config.baseUrl ?? BASE_URL
  }

  /**
   * Create an AgentTrust client from environment variables.
   * Reads AGENTTRUST_API_KEY automatically.
   *
   * @example
   * const at = AgentTrust.fromEnv()
   */
  static fromEnv(): AgentTrust {
    const apiKey = process.env.AGENTTRUST_API_KEY
    if (!apiKey) throw new Error('[AgentTrust] AGENTTRUST_API_KEY environment variable is not set')
    return new AgentTrust({ apiKey })
  }

  // ─── InjectionGuard ──────────────────────────────────────────────────────

  /**
   * Scan text for prompt injection, command execution, and social engineering.
   *
   * @example
   * const result = await at.injectionGuard(userMessage, {
   *   capabilities: ['send_messages', 'open_links'],
   *   channel: 'email',
   *   use_llm_review: true,
   * })
   * if (result.blocked) throw new Error('Injection detected')
   */
  async injectionGuard(
    text: string,
    options: InjectionGuardOptions
  ): Promise<InjectionGuardResult> {
    const response = await this._post('/injectionGuard', {
      text,
      capabilities: options.capabilities,
      ...(options.channel && { channel: options.channel }),
      ...(options.use_llm_review !== undefined && { use_llm_review: options.use_llm_review }),
      ...(options.exclusions && { exclusions: options.exclusions }),
      ...(options.custom_keywords && { custom_keywords: options.custom_keywords }),
    })

    return {
      ...response,
      blocked: response.suggested_mode === 'block',
      requiresHuman: response.suggested_mode === 'require_human',
    }
  }

  // ─── TrustCode ───────────────────────────────────────────────────────────

  /**
   * Issue a one-time TrustCode that proves your agent's identity.
   *
   * @example
   * const code = await at.issue({
   *   preset: 'draft_only',
   *   ttl_seconds: 3600,
   *   payload: { intent: 'schedule_meeting', message: 'Scheduling on behalf of Acme Corp.' }
   * })
   */
  async issue(options: IssueOptions = {}): Promise<TrustCode> {
    return this._post('/issue', {
      preset: options.preset ?? 'standard',
      ...(options.ttl_seconds && { ttl_seconds: options.ttl_seconds }),
      ...(options.payload && { payload: options.payload }),
    })
  }

  /**
   * Verify a TrustCode. No API key required — anyone can verify.
   *
   * @example
   * const identity = await at.verify('gFs2-jbQE-GddW')
   * if (identity.verified) console.log('Agent:', identity.issuer_agent_id)
   */
  async verify(code: string): Promise<VerifyResult> {
    return this._post('/verify', { code }, { auth: false })
  }

  // ─── Internal ────────────────────────────────────────────────────────────

  private async _post(
    path: string,
    body: Record<string, unknown>,
    opts: { auth?: boolean } = { auth: true }
  ): Promise<any> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }

    if (opts.auth !== false) {
      headers['Authorization'] = `Bearer ${this.apiKey}`
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      const error = await res.text()
      throw new Error(`[AgentTrust] API error ${res.status}: ${error}`)
    }

    return res.json()
  }
}

export default AgentTrust

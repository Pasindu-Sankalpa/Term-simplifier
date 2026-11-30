// Types shared by the client and the server.

export type Classification = 'positive' | 'neutral' | 'negative';
export type Severity = 'info' | 'low' | 'medium' | 'high';
export type Grade = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type DocumentType = 'terms_of_service' | 'privacy_policy' | 'other';
export type SortMode = 'manual' | 'alphabetical' | 'updated';
/** "system" follows the operating system's light/dark setting. */
export type Theme = 'dark' | 'light' | 'system';

export const CATEGORIES = [
  'Data Collection',
  'Data Sharing',
  'Data Retention',
  'AI and Automated Decision-Making',
  'User Rights',
  'Account Termination',
  'Security',
  'Third-Party Services',
  'Dispute Resolution',
  'Changes to Terms',
  'Cookies and Tracking',
  'Advertising',
  'Payments and Refunds',
  'Children',
  'Other',
] as const;

/** PDF-space rectangle, origin top-left, in PDF points at scale 1. */
export interface Rect { x: number; y: number; w: number; h: number }

export interface BoundingBox { pageWidth: number; pageHeight: number; rects: Rect[] }

export interface DocumentPage { pageNumber: number; text: string; width: number; height: number }

export interface Finding {
  id: string;
  title: string;
  description: string;
  originalText: string;
  category: string;
  classification: Classification;
  severity: Severity;
  pageNumber: number;
  section: string;
  textStartOffset: number; // offsets into DocumentPage.text
  textEndOffset: number;
  boundingBox: BoundingBox | null;
  isTop: boolean;
}

export interface AnalysisResult {
  companyName: string;
  companyDomain: string;
  companyLogo: string;
  documentType: DocumentType;
  documentTitle: string;
  summary: string;
  grade: Grade;
  score: number;
  findings: Finding[];
  pages: DocumentPage[];
}

export interface Reference {
  id: number; // the [n] marker used in the message text
  pageNumber: number;
  quote: string;
  verified: boolean;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  references: Reference[];
  insufficient?: boolean;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  companyName: string;
  companyLogo: string;
  documentType: DocumentType;
  documentTitle: string;
  grade: Grade;
  analysisStatus: 'complete' | 'failed';
  manualOrder: number;
  createdAt: string;
  updatedAt: string;
  topFindings: Finding[];
}

export interface DocumentInfo {
  id: string;
  originalFileName: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: string;
  pages: DocumentPage[];
}

export interface ConversationDetail extends ConversationSummary {
  summary: string;
  score: number;
  document: DocumentInfo;
  findings: Finding[];
  messages: Message[];
}

export interface Preferences {
  conversationSortMode: SortMode;
  manualConversationOrder: string[];
  theme: Theme;
  /** Chosen AI model: an entry name from config.jsonc → model.providers. null = the configured default. */
  model: string | null;
  /** Dragged panel widths, % of the window width. null = config.ui default. */
  sidebarWidth: number | null;
  documentPanelWidth: number | null;
}

/** One entry of config.jsonc → model.providers, as listed in Settings → AI model. */
export interface ModelOption {
  /** The entry's name in config.jsonc (the provider name, e.g. "ollama"). */
  id: string;
  /** The entry's "model" value (e.g. "llama3.1:8b"). */
  model: string;
}

export interface PublicUser { id: string; name: string; email: string; profileImage: string }

/** account: the MongoDB username history is saved under (sent only while connected). */
export interface CloudStatus { connected: boolean; error: string | null; account?: string | null }

/** `user.id` is the Google account id. `expiresAt` is when the sign-in session ends (null when signed out). */
export interface SessionInfo { user: PublicUser | null; cloud: CloudStatus; expiresAt: string | null }

export interface PublicConfig {
  appName: string;
  defaultTheme: Theme;
  googleEnabled: boolean;
  /** Google's OAuth client ID for this app (public), used to open Google's sign-in window. */
  googleClientId: string | null;
  mongoConfigured: boolean;
  /** Seconds between automatic reconnect attempts while signed in without a database connection (0 = off). */
  cloudRetrySeconds: number;
  maxUploadMB: number;
  /** Every model entry in config.jsonc, in file order. */
  models: ModelOption[];
  /** Entry used until someone picks another one (config.jsonc → model.provider). */
  defaultModel: string;
  /** sidebarWidth / documentPanelWidth: default panel widths, % of the window width. */
  ui: { homePageSize: number; defaultSort: SortMode; sidebarWidth: number; documentPanelWidth: number };
}

/** Progress events streamed by POST /api/analyze (NDJSON). */
export type AnalyzeEvent =
  | { type: 'stage'; stage: AnalyzeStage; message: string; progress?: number }
  | { type: 'result'; result: AnalysisResult }
  | { type: 'error'; error: string };

export type AnalyzeStage = 'upload' | 'extract' | 'clauses' | 'evaluate' | 'insights';

export interface ChatRequest {
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  pages: { pageNumber: number; text: string }[];
  context: { companyName: string; documentType: DocumentType; findings: ChatFinding[] };
  /** Model entry to answer with; missing or unknown = the configured default. */
  model?: string | null;
}

/** A finding as the chat model sees it. */
export interface ChatFinding {
  title: string;
  pageNumber: number;
  category: string;
  description?: string;
  /** Verbatim text from the document (the finding's evidence). */
  quote?: string;
  section?: string;
  classification?: Classification;
  severity?: Severity;
  /** 1–5: its position in the results card's top findings; null when it isn't one of them. */
  topRank?: number | null;
}

export interface ChatResponse { answer: string; references: Reference[]; insufficient: boolean }

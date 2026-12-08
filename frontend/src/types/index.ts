export type HealthRating = 'Green' | 'Yellow' | 'Red' | 'Unknown';
export type TxStatus = 'Completed' | 'Failed' | 'Cancelled' | 'In Progress' | 'Skipped';
export type ExecStatus = 'Running' | 'Completed' | 'Failed' | 'Cancelled' | 'Partial';

export interface SapSystem {
  _id: string;
  systemId: string;
  name: string;
  environment: 'Production' | 'QA' | 'Development' | 'Sandbox';
  logonEntry: string;
  connectionString?: string;
  client: string;
  language: string;
  host?: string;
  hasCredentials?: boolean;
  hasCustomUser?: boolean;
  sapUserMasked?: string;
  isEnabled: boolean;
  connectionStatus: 'Connected' | 'Disconnected' | 'Unknown' | 'Error';
  overallHealth: HealthRating;
  lastExecutionId?: string;
  lastExecutionAt?: string;
  lastExecutionDurationMs?: number;
  lastStats?: {
    totalTransactions: number;
    successfulTransactions: number;
    failedTransactions: number;
    cancelledTransactions: number;
    warningsCount: number;
    criticalIssuesCount: number;
  };
}

export interface CancellationInfo {
  isCancelled: boolean;
  reason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  source?: string;
  cancelledItemsCount?: number;
  cancelledItems?: Array<{
    type?: string;
    name?: string;
    user?: string;
    date?: string;
    time?: string;
    status?: string;
  }>;
}

export interface TransactionExecution {
  _id: string;
  executionId: string;
  executionCode: string;
  systemId: string;
  systemName: string;
  tcode: string;
  tcodeName: string;
  description: string;
  status: TxStatus;
  healthRating: HealthRating;
  startedAt: string;
  endedAt?: string;
  durationMs: number;
  retryCount: number;
  warningsCount: number;
  errorsCount: number;
  cancellationInfo?: CancellationInfo;
  errorMessage?: string;
  possibleExplanation?: string;
  summaryText?: string;
  requestPhrase?: string;
  screenshotIds: string[];
  csvReportIds: string[];
}

export interface RecurringIssue {
  tcode: string;
  message: string;
  errorMessage?: string;
  rootCause?: string;
  correctiveAction?: string;
  action?: string;
  severity: HealthRating;
  distinctDays: number;
  totalOccurrences: number;
  dates?: string[];
}

export interface TransactionResult {
  _id: string;
  transactionExecutionId: string;
  tcode: string;
  extractedMetrics: Record<string, unknown>;
  findings: Array<{
    severity: HealthRating;
    message: string;
    action?: string;
    errorMessage?: string;
    rootCause?: string;
    correctiveAction?: string;
    recurring?: boolean;
    recurringDays?: number;
  }>;
  warnings: string[];
  errors: string[];
  tables: Array<{ title: string; headers: string[]; rows: unknown[][]; rowCount: number }>;
  rawTexts: Array<{ title: string; content: string }>;
  executionLogs: string[];
}

export interface AutomationExecution {
  _id: string;
  executionCode: string;
  triggerType: 'manual' | 'scheduled' | 'cli';
  triggeredBy: string;
  systemId: string;
  systemName: string;
  environment: string;
  status: ExecStatus;
  overallHealth: HealthRating;
  startedAt: string;
  endedAt?: string;
  durationMs: number;
  totalTransactions: number;
  completedTransactions: number;
  successfulTransactions: number;
  failedTransactions: number;
  cancelledTransactions: number;
  warningsCount: number;
  criticalErrorsCount: number;
  healthScorePercent: number;
  currentTcode?: string;
  errorMessage?: string;
  cancellationDetails?: Array<{
    tcode: string;
    reason: string;
    source: string;
    cancelledAt: string;
  }>;
  topRecurringIssues?: RecurringIssue[];
}

export interface ScreenshotMeta {
  _id: string;
  executionId: string;
  transactionExecutionId: string;
  systemId: string;
  tcode: string;
  label: string;
  filename: string;
  sizeBytes: number;
  sequence: number;
  capturedAt: string;
}

export interface ReportMeta {
  _id: string;
  executionId: string;
  transactionExecutionId?: string;
  systemId: string;
  tcode: string;
  reportType: 'docx' | 'docx_mail' | 'html' | 'txt' | 'csv' | 'csv_summary' | 'zip';
  title: string;
  filename: string;
  sizeBytes: number;
  generatedAt: string;
}

export interface LiveExecutionState {
  isRunning: boolean;
  executionId: string | null;
  executionCode: string | null;
  systemId: string | null;
  status: string;
  currentTcode: string;
  completedCount: number;
  totalCount: number;
  progressPercent: number;
  logs: Array<{ tcode: string; level: string; message: string; timestamp: string }>;
  errors: Array<{ tcode: string; level: string; message: string; timestamp: string }>;
}

export interface ScheduleConfig {
  _id: string;
  enabled: boolean;
  frequencyType: 'once_daily' | 'three_times_daily' | 'custom';
  executionTimes: string[];
  daysOfWeek: number[];
  startDate: string | null;
  endDate: string | null;
  systemIds?: string[];
  selectedTcodes: string[];
  screenshotsEnabled: boolean;
  shotPages: number;
  mailEnabled: boolean;
  mailMode: 'graph' | 'outlook' | 'smtp';
  mailRecipients: string[];
  nextScheduledAt: string | null;
  lastTriggeredAt: string | null;
}

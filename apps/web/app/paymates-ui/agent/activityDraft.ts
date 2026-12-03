export type ActivityVoiceReceiptItem = {
  name: string;
  amount: number;
  participantNames: string[];
};

export type ActivityVoiceReceipt = {
  title: string;
  merchantName?: string | null;
  amount: number;
  payerName?: string | null;
  participantNames: string[];
  items: ActivityVoiceReceiptItem[];
};

export type ActivityVoiceMember = {
  name: string;
  personId?: string | null;
};

export type ActivityVoiceDraft = {
  title: string;
  description: string;
  startsAt: string | null;
  members: ActivityVoiceMember[];
  receipts: ActivityVoiceReceipt[];
  transcript: string;
  missing: string[];
  phase: 'collecting' | 'processing' | 'confirming' | 'submitting' | 'success' | 'error';
  error?: string;
};

export type ActivityVoiceDraftPatch = Partial<Omit<ActivityVoiceDraft, 'phase' | 'missing' | 'transcript'>> & {
  reset?: boolean;
  phase?: ActivityVoiceDraft['phase'];
  missing?: string[];
  transcript?: string;
  error?: string;
};

export const EMPTY_ACTIVITY_VOICE_DRAFT: ActivityVoiceDraft = {
  title: '',
  description: '',
  startsAt: null,
  members: [],
  receipts: [],
  transcript: '',
  missing: ['Tên hoạt động', 'Thành viên'],
  phase: 'collecting',
};

export type ActivityVoiceWorkflowSurface =
  | 'update_activity'
  | 'add_invoice'
  | 'update_invoice'
  | 'split_invoice'
  | 'resolve_clarification'
  | 'settlement'
  | 'send_reminder';

export type ActivityVoiceWorkflowField = {
  label: string;
  value: string;
};

export type ActivityVoiceWorkflowDraft = {
  surface: ActivityVoiceWorkflowSurface;
  title: string;
  fields: ActivityVoiceWorkflowField[];
  missing: string[];
  transcript: string;
  phase: 'collecting' | 'processing' | 'confirming' | 'submitting' | 'success' | 'error';
  error?: string;
};

export type ActivityVoiceWorkflowDraftPatch = Partial<ActivityVoiceWorkflowDraft> & {
  fields?: ActivityVoiceWorkflowField[];
};

export type AiInvoiceDraft = {
  activityId: string;
  title: string;
  merchantName: string;
  amount: number;
  payerId: string;
  participantIds: string[];
  items: Array<{ name: string; amount: number; participantIds: string[] }>;
  source: 'image' | 'voice';
  version: number;
};

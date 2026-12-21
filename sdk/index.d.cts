export type SupportTopic =
  | 'open-ticket'
  | 'ticket-privacy'
  | 'no-api-key'
  | 'self-host'
  | 'veyra-echo'
  | 'bug-report'
  | 'music-playback'
  | 'music-queue'
  | 'music-lavalink';

export interface SupportTopicDefinition {
  readonly label: string;
  readonly question: string;
}

export interface SupportAnswer {
  answer: string;
  sources: string[];
}

export interface SupportClientOptions {
  origin: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface SupportClient {
  lookup(topic: SupportTopic): Promise<SupportAnswer | null>;
}

export const SUPPORT_TOPICS: Readonly<Record<SupportTopic, SupportTopicDefinition>>;
export function createSupportClient(options: SupportClientOptions): SupportClient;
export function normalizeSupportOrigin(origin?: string | null): string | null;

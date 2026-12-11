export interface AIUsageClientConfig {
  apiKey: string;
  baseUrl?: string;
}

export interface TrackUsageInput {
  eventId: string;
  customerId: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  metadata?: Record<string, unknown>;
}

export interface TrackUsageResponse {
  eventId: string;
  cost: string;
  remainingBalance: string;
}

export interface CreateTopupSessionInput {
  customerId: string;
  amount: string;
  currency?: string;
  successUrl: string;
  cancelUrl: string;
}

export class AIUsageClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config: AIUsageClientConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? "http://localhost:3000").replace(
      /\/$/,
      ""
    );
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const data = (await res.json()) as T & { error?: string; message?: string };
    if (!res.ok) {
      throw new Error(data.message ?? data.error ?? `HTTP ${res.status}`);
    }
    return data;
  }

  trackUsage(input: TrackUsageInput): Promise<TrackUsageResponse> {
    return this.request<TrackUsageResponse>("/api/v1/usage", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  getWallet(customerExternalId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      `/api/v1/customers/${encodeURIComponent(customerExternalId)}/wallet`,
      { method: "GET" }
    );
  }

  createTopupSession(
    input: CreateTopupSessionInput
  ): Promise<{ paymentId: string; sessionId: string; checkoutUrl: string | null }> {
    return this.request(
      `/api/v1/customers/${encodeURIComponent(input.customerId)}/topup`,
      {
        method: "POST",
        body: JSON.stringify({
          amount: input.amount,
          currency: input.currency ?? "USD",
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
        }),
      }
    );
  }
}

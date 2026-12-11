export interface DefaultModelPrice {
  provider: string;
  model: string;
  inputPricePer1K: string;
  outputPricePer1K: string;
  currency: string;
}

export const DEFAULT_MODEL_PRICING: readonly DefaultModelPrice[] = [
  {
    provider: "openai",
    model: "gpt-4o",
    inputPricePer1K: "0.0025",
    outputPricePer1K: "0.0100",
    currency: "USD",
  },
  {
    provider: "openai",
    model: "gpt-4o-mini",
    inputPricePer1K: "0.00015",
    outputPricePer1K: "0.0006",
    currency: "USD",
  },
  {
    provider: "anthropic",
    model: "claude-3-5-sonnet-20241022",
    inputPricePer1K: "0.0030",
    outputPricePer1K: "0.0150",
    currency: "USD",
  },
  {
    provider: "google",
    model: "gemini-2.5-flash",
    inputPricePer1K: "0.00015",
    outputPricePer1K: "0.0006",
    currency: "USD",
  },
];

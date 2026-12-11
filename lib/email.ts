import { Resend } from "resend";
import { logger } from "./logger";

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!resendClient) {
    resendClient = new Resend(key);
  }
  return resendClient;
}

async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  const resend = getResend();
  const from = process.env.EMAIL_FROM ?? "AIUsage <alerts@aiusage.dev>";

  if (!resend) {
    logger.info("Email skipped (RESEND_API_KEY not configured)", {
      to: params.to,
      subject: params.subject,
    });
    return;
  }

  try {
    await resend.emails.send({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
  } catch (err) {
    logger.error("Failed to send email via Resend", {
      to: params.to,
      subject: params.subject,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function sendLowBalanceAlert(params: {
  to: string;
  customerExternalId: string;
  balance: string;
  threshold: string;
  currency: string;
}): Promise<void> {
  await sendEmail({
    to: params.to,
    subject: `[AIUsage] Low balance alert for ${params.customerExternalId}`,
    html: `
      <h2>Low Wallet Balance Alert</h2>
      <p>Customer <strong>${params.customerExternalId}</strong> has fallen below your alert threshold.</p>
      <ul>
        <li>Current Balance: <strong>${params.balance} ${params.currency}</strong></li>
        <li>Alert Threshold: <strong>${params.threshold} ${params.currency}</strong></li>
      </ul>
      <p>Top up the wallet or enable Auto Top-Up in your AIUsage dashboard.</p>
    `,
  });
}

export async function sendPaymentFailedEmail(params: {
  to: string;
  customerExternalId: string;
  amount: string;
  currency: string;
  reason?: string;
}): Promise<void> {
  await sendEmail({
    to: params.to,
    subject: `[AIUsage] Payment failed for ${params.customerExternalId}`,
    html: `
      <h2>Payment Failed</h2>
      <p>A wallet top-up for customer <strong>${params.customerExternalId}</strong> failed.</p>
      <ul>
        <li>Amount: <strong>${params.amount} ${params.currency}</strong></li>
        ${params.reason ? `<li>Reason: ${params.reason}</li>` : ""}
      </ul>
      <p>If auto top-up was enabled, it has been paused until a valid payment method is added.</p>
    `,
  });
}

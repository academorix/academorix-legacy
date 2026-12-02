// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const assistantApprovalLinkKey = secret("AssistantApprovalLinkKey");

export const appleMessagesWebhookSecret = secret("AppleMessagesWebhookSecret");

export const telegramAssistantBotToken = secret("TelegramAssistantBotToken");

export const telegramAssistantWebhookSecret = secret("TelegramAssistantWebhookSecret");

export const turnstileSecretKey = secret("TurnstileSecretKey");

export const turnstileSiteKey = secret("TurnstileSiteKey");

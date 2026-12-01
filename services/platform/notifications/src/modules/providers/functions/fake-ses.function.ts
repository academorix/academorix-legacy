import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import { overrideEmailSender } from "../../notifications/services/channels.service";
import type { EmailInput } from "./email.function";
import { sesEmail, type SesRequestBody } from "../services/ses.service";
import { setProviderFetchForTests } from "../services/sms.service";

/*
 * Amazon SES fake for `encore test`: `sendEmail` runs the REAL SES adapter (request building,
 * SigV4, error mapping) against a fake HTTP answer, so a test asserts what SES would receive. It
 * records the `SendEmail` request body (`request`, with the decoded `mime`) beside the input.
 * `failNext({ status, type, message })` scripts an AWS error answer. No network, no secret; the
 * credentials are inert test values.
 * Usage: `const ses = fakeSes(); … ses.assertSent({ to }); afterEach(ses.restore)`.
 */

export interface SesRecord {
  input: EmailInput;
  request: SesRequestBody;
  /** The raw MIME message, decoded. */
  mime: string;
  url: string;
  headers: Record<string, string>;
}

export interface SesMatch {
  to?: string;
  subject?: string;
  /** Substring of the decoded MIME. */
  mimeContains?: string;
}

export interface SesFailure {
  status: number;
  type: string;
  message?: string;
}

const matches = (r: SesRecord, m: SesMatch) =>
  (m.to === undefined || r.input.to === m.to) &&
  (m.subject === undefined || r.input.subject.includes(m.subject)) &&
  (m.mimeContains === undefined || r.mime.includes(m.mimeContains));

export const FAKE_SES_CONFIG = {
  accessKeyId: "sentinel-ses-key-id-0a1b2c3d-never-printed",
  secretAccessKey: "sentinel-ses-secret-4e5f6a7b-never-printed",
  region: "me-central-1",
  configurationSet: "academorix-test",
};

export function fakeSes(config = FAKE_SES_CONFIG) {
  const rec = fakeRecorder<SesRecord, SesMatch, SesFailure>("ses email", matches);
  let pending: EmailInput | null = null;
  setProviderFetchForTests(async (url, init) => {
    const request = JSON.parse(String(init.body)) as SesRecord["request"];
    const record: SesRecord = {
      input: pending!,
      request,
      mime: Buffer.from(request.Content.Raw.Data, "base64").toString("utf8"),
      url,
      headers: init.headers as Record<string, string>,
    };
    const f = rec.takeFailure(record);
    if (f)
      return new Response(JSON.stringify({ message: f.message ?? "" }), {
        status: f.status,
        headers: { "x-amzn-errortype": f.type },
      });
    return new Response(JSON.stringify({ MessageId: `ses_fake_${rec.record(record)}` }), {
      status: 200,
    });
  });
  overrideEmailSender(async (input) => {
    pending = input;
    return sesEmail.send(input, config);
  });
  return {
    ...rec.api,
    restore: () => {
      overrideEmailSender(null);
      setProviderFetchForTests(null);
    },
  };
}

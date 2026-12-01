/**
 * The example certificate of the closing band (`trustClosing.seal`, ACA-2323; boards
 * VerifiedMarks and CertificateVerify): a paper card with the certificate seal (`VerifyMark`
 * `cert`: the solid shield with a star and two ribbon tails), the award, a sample first name and
 * where to check it. A picture with one line in words (`role="img"`); it rests tilted at -3deg, is
 * always drawn on paper in both themes (`.light`) and rises in once in view (kit `Stagger`).
 */
import type { TrustClosingSection } from "@/src/constants/marketing/content";

import { Stagger } from "#components/land/kit/motion";
import { VerifyMark } from "./mark";

export function CertificateSeal({ seal }: { seal: NonNullable<TrustClosingSection["seal"]> }) {
  return (
    <Stagger className="vf-cert-wrap">
      <div aria-label={seal.label} className="vf-cert light" role="img">
        <div aria-hidden="true" className="vf-cert-in">
          <VerifyMark kind="cert" size={44} />
          <span className="vf-cert-award">{seal.award}</span>
          <span className="vf-cert-name">{seal.name}</span>
          <span className="vf-cert-line">
            {seal.line}
            <br />
            {seal.check}
          </span>
        </div>
      </div>
    </Stagger>
  );
}

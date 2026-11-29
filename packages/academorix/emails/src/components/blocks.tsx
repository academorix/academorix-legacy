import { Heading, Hr, Img, Section } from "../react/react-email";

import { color } from "../core/tokens";
import { DARK_HOOK } from "./dark-mode";
import { Cta, Paragraph } from "./parts";

/**
 * Email block types (re-exported from @academorix/domain for convenience).
 * Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types.
 */
export type EmailBlock =
  | { t: "heading"; text: string }
  | { t: "text"; text: string }
  | { t: "button"; label: string; url: string }
  | { t: "image"; url: string; alt: string }
  | { t: "divider" };

/**
 * Renders a closed block schema (heading, text, button, image, divider) using the existing
 * email parts. Validates in @academorix/domain; unknown block types render nothing
 * (defence in depth).
 */
export function Blocks({ blocks }: { blocks: EmailBlock[] }) {
  return (
    <>
      {blocks.map((block, i) => {
        if (block.t === "heading") {
          return (
            <Heading
              key={i}
              as="h2"
              className={DARK_HOOK.text}
              style={{
                margin: "0 0 16px",
                fontWeight: 700,
                fontSize: 20,
                lineHeight: "28px",
                color: color.graphite,
              }}
            >
              {block.text}
            </Heading>
          );
        }
        if (block.t === "text") {
          return <Paragraph key={i}>{block.text}</Paragraph>;
        }
        if (block.t === "button") {
          return (
            <Cta key={i} href={block.url}>
              {block.label}
            </Cta>
          );
        }
        if (block.t === "image") {
          return (
            <Section key={i} style={{ margin: "16px 0" }}>
              <Img
                src={block.url}
                alt={block.alt}
                style={{
                  maxWidth: "100%",
                  height: "auto",
                  display: "block",
                  border: 0,
                }}
              />
            </Section>
          );
        }
        if (block.t === "divider") {
          return (
            <Hr
              key={i}
              className={DARK_HOOK.rule}
              style={{
                borderColor: color.border,
                margin: "20px 0",
              }}
            />
          );
        }
        // Unknown block type: render nothing (defence in depth; validation already refused it)
        return null;
      })}
    </>
  );
}

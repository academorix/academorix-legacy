import { Button, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { WorkspacePicker } from "@/components/dashboard/workspace/workspace-picker";
import { useT } from "@/components/i18n/i18n";
import type { Workspace } from "@/functions/workspace-directory.function";

import { StepCard } from "./parts";

/** Choose your academy: shown when the account belongs to more than one. */
export function ChooseAcademyStep({
  email,
  workspaces,
  onBack,
  onPick,
}: {
  email: string;
  workspaces: readonly Workspace[];
  onBack: () => void;
  onPick: (workspace: Workspace) => void;
}) {
  const t = useT();
  return (
    <StepCard testId="sign-in-academy" onBack={onBack}>
      <div>
        <h2 className="type-h3">{t("auth.signIn.chooseAcademy")}</h2>
        <p className="type-small text-muted" dir="ltr">
          {email}
        </p>
      </div>
      <WorkspacePicker workspaces={workspaces} onPick={onPick} />
    </StepCard>
  );
}

/**
 * "Find your academy": the academies an account belongs to are never disclosed before sign-in,
 * so this signs in with the email; the academy list comes from the session afterwards.
 */
export function FindAcademyStep({
  onBack,
  onFind,
}: {
  onBack: () => void;
  onFind: (email: string) => void;
}) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <StepCard testId="sign-in-find" onBack={onBack}>
      <h2 className="type-h3">{t("auth.signIn.findAcademy")}</h2>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
            return setError(t("auth.signIn.error.email"));
          onFind(email.trim());
        }}
      >
        <p className="type-small text-muted">{t("auth.signIn.findAcademyHint")}</p>
        <TextField
          fullWidth
          isInvalid={Boolean(error)}
          type="email"
          value={email}
          onChange={(v) => {
            setEmail(v);
            setError(null);
          }}
        >
          <Label>{t("auth.signIn.email")}</Label>
          <Input
            autoComplete="email"
            dir="ltr"
            placeholder="you@academy.com" /* i18n-ignore: example address */
          />
          <FieldError>{error}</FieldError>
        </TextField>
        <Button fullWidth type="submit">
          {t("auth.signIn.continue")}
        </Button>
      </form>
    </StepCard>
  );
}

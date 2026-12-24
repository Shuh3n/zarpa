import { Button, Card, ProgressBar } from "../../ui";
import { useI18n } from "../../i18n/I18n";
import type { UpdateState } from "./useUpdater";

export interface UpdateCardProps {
  currentVersion: string | null;
  state: UpdateState;
  onCheck: () => void;
  onInstall: () => void;
}

/** Presentational "Updates" card for the Settings screen. */
export function UpdateCard({ currentVersion, state, onCheck, onInstall }: UpdateCardProps) {
  const { t } = useI18n();
  const busy = state.kind === "checking" || state.kind === "downloading";

  return (
    <Card
      icon="update"
      title={t("updatesTitle")}
      subtitle={currentVersion ? t("updatesVersion", { version: currentVersion }) : undefined}
    >
      <div className="setting">
        <Button variant="ghost" size="sm" disabled={busy} onClick={onCheck}>
          {state.kind === "checking" ? t("updatesChecking") : t("updatesCheck")}
        </Button>
        {state.kind === "upToDate" && <span className="setting__note">{t("updatesUpToDate")}</span>}
        {state.kind === "available" && (
          <>
            <span className="setting__note">
              {t("updatesAvailable", { version: state.version })}
            </span>
            <Button size="sm" onClick={onInstall}>
              {t("updatesInstall")}
            </Button>
          </>
        )}
      </div>
      {state.kind === "available" && state.notes && <p className="setting__note">{state.notes}</p>}
      {state.kind === "downloading" && (
        <ProgressBar value={state.percent / 100} label={t("updatesDownloading")} />
      )}
      {state.kind === "error" && (
        <p className="setting__error" role="alert">
          {t(state.step === "install" ? "updatesInstallError" : "updatesError", {
            message: state.message,
          })}
        </p>
      )}
    </Card>
  );
}

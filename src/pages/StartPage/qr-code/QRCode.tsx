import React, { useCallback, useId, useRef, useState } from "react";
import clsx from "clsx";
import { QRCodeSVG } from "qrcode.react";
import styles from "./QRCode.module.css";

// lib.dom types navigator.clipboard as always present, but browsers leave it out of
// insecure contexts (plain HTTP).
function getClipboard(): Clipboard | undefined {
  return navigator.clipboard;
}

type CopyFeedback = "idle" | "copied" | "failed";

const COPY_FEEDBACK_TEXT: Record<CopyFeedback, string> = {
  idle: "",
  copied: "Copied",
  failed: "Copy failed. Select the link above and copy it manually.",
};

interface QRCodeProps {
  invitationLink: string;
  gameId: number | undefined;
  isLobbyFull: boolean;
  children?: React.ReactNode;
}

function QRCode({ invitationLink, gameId, isLobbyFull, children }: QRCodeProps): React.JSX.Element {
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback>("idle");
  const invitationLinkInputRef = useRef<HTMLInputElement>(null);
  const copyFeedbackId = useId();

  const copyInvitationLink = useCallback(async (): Promise<void> => {
    if (!invitationLink) {
      return;
    }

    const clipboard = getClipboard();

    try {
      if (clipboard) {
        await clipboard.writeText(invitationLink);
      } else {
        const tempInput = document.createElement("input");
        tempInput.value = invitationLink;
        document.body.append(tempInput);
        tempInput.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(tempInput);

        if (!copied) {
          throw new Error("Copy command failed");
        }
      }

      setCopyFeedback("copied");
    } catch {
      setCopyFeedback("failed");
      invitationLinkInputRef.current?.focus();
      invitationLinkInputRef.current?.select();
    }
  }, [invitationLink]);

  const heading = isLobbyFull ? "Room is full" : "Scan the QR code to join the game";
  const statusText = isLobbyFull ? "New players cannot join right now." : "";

  return (
    <div className={styles.qrCodeOverlay}>
      <div className={clsx(styles.qrCodeContainer, isLobbyFull && styles.qrCodeContainerFull)}>
        <h4 className={styles.qrCodeHeading}>{heading}</h4>
        <p className={styles.qrCodeStatus} aria-live="polite">
          {statusText}
        </p>

        <div className={styles.qrCodeStage}>
          <div className={clsx(styles.qrCodeWrapper, isLobbyFull && styles.qrCodeWrapperBlurred)}>
            <QRCodeSVG
              value={invitationLink}
              size={200}
              level="H"
              bgColor="#ffffff"
              fgColor="#000000"
            />
          </div>
        </div>

        <div className={styles.gameIdSection}>
          <span className={styles.gameIdLabel}>GAME ID</span>
          <span className={styles.gameIdValue}>#{gameId}</span>
        </div>

        <div className={styles.invitationLinkBox}>
          <input
            ref={invitationLinkInputRef}
            type="text"
            readOnly
            value={invitationLink}
            aria-label="Invitation link"
            aria-describedby={copyFeedbackId}
            className={styles.invitationLinkInput}
            onFocus={(event) => {
              event.currentTarget.select();
            }}
          />
          <button
            type="button"
            className={styles.copyButton}
            onClick={() => void copyInvitationLink()}
          >
            Copy Invite Link
          </button>
          <span id={copyFeedbackId} className={styles.copyFeedback} aria-live="polite">
            {COPY_FEEDBACK_TEXT[copyFeedback]}
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

export default React.memo(QRCode);

import type React from "react";
import { Dialog } from "@/shared/ui/dialog";
import styles from "./Overlay.module.css";

interface OverlayProps {
  isOpen?: boolean;
  onClose?: () => void;
  className?: string;
  backdropClassName?: string;
  src?: string;
  children: React.ReactNode;
  ariaLabel?: string;
  ariaLabelledBy?: string;
}

function Overlay({
  isOpen,
  onClose,
  className,
  backdropClassName,
  src,
  children,
  ariaLabel,
  ariaLabelledBy,
}: OverlayProps): React.JSX.Element {
  const containerClass = className ?? styles.overlayBox ?? "";
  const backgroundClass = backdropClassName ?? styles.overlayBackground ?? "";

  const dialogProps: React.ComponentProps<typeof Dialog> = {
    className: containerClass,
    backdropClassName: backgroundClass,
    children,
  };

  if (isOpen !== undefined) {
    dialogProps.isOpen = isOpen;
  }

  if (onClose !== undefined) {
    dialogProps.onClose = onClose;
  }

  if (src !== undefined) {
    dialogProps.closeIconSrc = src;
  }

  if (ariaLabel !== undefined) {
    dialogProps.ariaLabel = ariaLabel;
  }

  if (ariaLabelledBy !== undefined) {
    dialogProps.ariaLabelledBy = ariaLabelledBy;
  }

  return <Dialog {...dialogProps} />;
}

export default Overlay;

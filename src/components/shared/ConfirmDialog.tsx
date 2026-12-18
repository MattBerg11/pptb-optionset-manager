import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { WarningRegular } from "@fluentui/react-icons";
import type { ReactNode } from "react";

interface ConfirmDialogProps {
    open: boolean;
    title: string;
    message: ReactNode;
    confirmLabel?: string;
    confirmIntent?: "primary" | "danger";
    cancelLabel?: string;
    onConfirm: () => void | Promise<void>;
    onCancel: () => void;
}

const useStyles = makeStyles({
    surface: {
        maxWidth: "480px",
        width: "90vw",
    },
    // Keeps labels such as "Discard and switch" on one line
    confirmButton: {
        whiteSpace: "nowrap",
    },
    dangerButton: {
        backgroundColor: tokens.colorStatusDangerBackground3,
        // White on red in both themes (colorNeutralForegroundInverted turns black in dark mode)
        color: tokens.colorNeutralForegroundOnBrand,
        ":hover": { backgroundColor: tokens.colorStatusDangerBackground3, color: tokens.colorNeutralForegroundOnBrand, opacity: 0.9 },
        ":active": { backgroundColor: tokens.colorStatusDangerBackground3, color: tokens.colorNeutralForegroundOnBrand, opacity: 0.8 },
    },
});

export function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel = "Confirm",
    confirmIntent = "primary",
    cancelLabel = "Cancel",
    onConfirm,
    onCancel,
}: ConfirmDialogProps): JSX.Element {
    const styles = useStyles();

    return (
        <Dialog open={open} onOpenChange={(_, data) => !data.open && onCancel()}>
            <DialogSurface className={styles.surface}>
                <DialogBody>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogContent>{message}</DialogContent>
                    <DialogActions>
                        <Button
                            appearance={confirmIntent === "danger" ? "primary" : "secondary"}
                            icon={confirmIntent === "danger" ? <WarningRegular /> : undefined}
                            className={mergeClasses(styles.confirmButton, confirmIntent === "danger" && styles.dangerButton)}
                            onClick={() => void onConfirm()}
                        >
                            {confirmLabel}
                        </Button>
                        <Button appearance="secondary" onClick={onCancel}>
                            {cancelLabel}
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
}

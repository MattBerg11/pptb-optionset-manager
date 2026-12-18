import { Button, Tooltip, makeStyles, tokens } from "@fluentui/react-components";
import { ArrowClockwiseRegular } from "@fluentui/react-icons";

interface ActionBarProps {
    actionButtons: Array<{ key: string; element: JSX.Element; alignEnd?: boolean }>;
    /** Re-reads the open option set into the grid; the sidebar is left alone */
    onReloadOptionSet?: () => void;
    /** Off when no saved option set is open, or while one is loading or saving */
    reloadDisabled?: boolean;
}

const useStyles = makeStyles({
    actionBar: {
        display: "flex",
        padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
        borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke1}`,
        backgroundColor: tokens.colorNeutralBackground1,
    },
    actionBarInner: {
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "space-between",
        gap: tokens.spacingHorizontalM,
        width: "100%",
    },
    actionButtons: {
        display: "flex",
        gap: tokens.spacingHorizontalXS,
        flexWrap: "wrap",
    },
});

export function ActionBar({ actionButtons, onReloadOptionSet, reloadDisabled }: ActionBarProps): JSX.Element {
    const styles = useStyles();

    return (
        <div className={styles.actionBar} role="toolbar" aria-label="Action bar">
            <div className={styles.actionBarInner}>
                <div className={styles.actionButtons}>
                    {onReloadOptionSet && (
                        <Tooltip content={reloadDisabled ? "Open a saved option set to reload it" : "Reload option set from Dataverse"} relationship="description">
                            {/* disabledFocusable keeps hover and focus, so the tooltip can say why the button is off */}
                            <Button size="small" appearance="subtle" icon={<ArrowClockwiseRegular />} onClick={onReloadOptionSet} disabledFocusable={reloadDisabled} aria-label="Reload option set" />
                        </Tooltip>
                    )}
                    {actionButtons
                        .filter((button) => !button.alignEnd)
                        .map(({ key, element }) => (
                            <span key={key}>{element}</span>
                        ))}
                </div>
                <div className={styles.actionButtons}>
                    {actionButtons
                        .filter((button) => button.alignEnd)
                        .map(({ key, element }) => (
                            <span key={key}>{element}</span>
                        ))}
                </div>
            </div>
        </div>
    );
}

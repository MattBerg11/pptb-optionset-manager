import { Button, FluentProvider, Tooltip, makeStyles, tokens } from "@fluentui/react-components";
import { ArrowImportRegular, OpenRegular } from "@fluentui/react-icons";
import { useCallback, useMemo, useState } from "react";
import { DataverseMetadataService } from "../services/dataverseMetadataService";
import { ConfirmDialog, EmptyState } from "../components/shared";
import { ActionBar, StatusBar, TabNavigation } from "../components/editor";
import { BuilderTab } from "../components/editor";
import { CodeTab, CodeTabActions, type CodeFormat } from "../components/editor/CodeTab";
import { ConflictDialog, ImportModal, SaveProgressDialog, SaveReviewDialog } from "../components/modals";
import { SettingsPanel } from "../components/sidebars";
import { SidebarPanel } from "../components/sidebars";
import { isGlobalChoiceColumn } from "../models/optionSetModels";
import { useOptionSetBuilder } from "../hooks/useOptionSetBuilder";
import { usePageOrchestration } from "../hooks/usePageOrchestration";
import { useSaveLoad } from "../hooks/useSaveLoad";
import { useSettings } from "../hooks/useSettings";
import { useConnection } from "../hooks/useToolboxAPI";
import { useThemeSync } from "../hooks/useThemeSync";
import { assignOptionValues } from "../utils/optionValues";
import { solutionOptionSetsUrl, tableUrl } from "../utils/makerPortalLinks";
import { useHasValidated } from "../hooks/useHasValidated";
import { useGridActiveState } from "../hooks/useGridActiveState";
import { useEnvironmentLanguages } from "../hooks/useEnvironmentLanguages";
import { useDefaultLanguageSync } from "../hooks/useDefaultLanguageSync";
import { useImportWarningNotification } from "../hooks/useImportWarningNotification";
import { useAutoSchemaName } from "../hooks/useAutoSchemaName";
import { deriveEntityName } from "../utils/deriveEntityName";

const useStyles = makeStyles({
    root: {
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        backgroundColor: tokens.colorNeutralBackground1,
        color: tokens.colorNeutralForeground1,
    },
    body: {
        display: "flex",
        flex: 1,
        overflow: "hidden",
        flexWrap: "nowrap",
        minWidth: "600px",
    },
    main: {
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
    },
    actionBar: {
        display: "flex",
        padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
        borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke1}`,
        backgroundColor: tokens.colorNeutralBackground1,
    },
    actionBarInner: {
        display: "flex",
        flexWrap: "wrap",
        gap: tokens.spacingHorizontalM,
        width: "100%",
        maxWidth: "960px",
    },
    actionStatusGroup: {
        display: "flex",
        gap: tokens.spacingHorizontalS,
        minHeight: "28px",
        flexWrap: "wrap",
    },
    actionButtons: {
        display: "flex",
        gap: tokens.spacingHorizontalXS,
        flexWrap: "wrap",
    },
    validateStatus: {
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorPaletteRedForeground2,
        fontWeight: tokens.fontWeightSemibold,
    },
    validateOk: {
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorPaletteGreenForeground1,
        fontWeight: tokens.fontWeightSemibold,
    },
    validateStatusWarning: {
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorPaletteYellowForeground2,
        fontWeight: tokens.fontWeightSemibold,
    },
    tabContent: {
        flex: 1,
        overflow: "auto",
        overflowX: "auto",
        padding: tokens.spacingVerticalM,
    },
    validationPanel: {
        marginBottom: tokens.spacingVerticalM,
        padding: tokens.spacingVerticalS,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorPaletteRedBorder2}`,
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorPaletteRedBackground1,
        display: "flex",
        flexDirection: "column",
        gap: tokens.spacingVerticalS,
    },
    validationPanelHeader: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: tokens.spacingHorizontalS,
        fontWeight: tokens.fontWeightSemibold,
        color: tokens.colorPaletteRedForeground2,
    },
    validationPanelHeaderActions: {
        display: "flex",
        alignItems: "center",
        gap: tokens.spacingHorizontalS,
    },
    validationIssueList: {
        display: "flex",
        flexDirection: "column",
        gap: tokens.spacingVerticalXS,
    },
    validationIssue: {
        display: "flex",
        flexDirection: "column",
        gap: tokens.spacingVerticalXXS,
        padding: tokens.spacingVerticalS,
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorNeutralBackground1,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    validationIssueError: {
        border: `${tokens.strokeWidthThin} solid ${tokens.colorPaletteRedBorder2}`,
    },
    validationIssueWarning: {
        border: `${tokens.strokeWidthThin} solid ${tokens.colorPaletteYellowBorder2}`,
    },
    validationIssueMessage: {
        fontSize: tokens.fontSizeBase300,
    },
    validationIssueClickable: {
        cursor: "pointer",
        ":hover": {
            backgroundColor: tokens.colorNeutralBackground2,
        },
    },
    validationIssuePath: {
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorNeutralForeground3,
    },
    validationIssueRow: {
        display: "flex",
        alignItems: "flex-start",
        gap: tokens.spacingHorizontalXS,
    },
    validationIssueIcon: {
        flexShrink: 0,
        marginTop: "2px",
        fontSize: "16px",
    },
    validationIssueIconError: {
        color: tokens.colorPaletteRedForeground2,
    },
    validationIssueIconWarning: {
        color: tokens.colorPaletteYellowForeground2,
    },
    validationSuccess: {
        marginBottom: tokens.spacingVerticalM,
        padding: tokens.spacingVerticalS,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorPaletteGreenBorder2}`,
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorPaletteGreenBackground1,
        display: "flex",
        alignItems: "center",
        gap: tokens.spacingHorizontalS,
        fontSize: tokens.fontSizeBase300,
        color: tokens.colorPaletteGreenForeground1,
        fontWeight: tokens.fontWeightSemibold,
    },
    saveSuccess: {
        marginBottom: tokens.spacingVerticalM,
        padding: tokens.spacingVerticalS,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorPaletteGreenBorder2}`,
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorPaletteGreenBackground1,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: tokens.spacingHorizontalS,
        fontSize: tokens.fontSizeBase300,
        color: tokens.colorPaletteGreenForeground1,
    },
    saveError: {
        marginBottom: tokens.spacingVerticalM,
        padding: tokens.spacingVerticalS,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorPaletteRedBorder2}`,
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorPaletteRedBackground1,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: tokens.spacingHorizontalS,
        fontSize: tokens.fontSizeBase300,
        color: tokens.colorPaletteRedForeground2,
    },
    statusBar: {
        display: "flex",
        alignItems: "center",
        gap: tokens.spacingHorizontalL,
        padding: tokens.spacingVerticalS,
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke1}`,
        backgroundColor: tokens.colorNeutralBackground2,
        fontSize: tokens.fontSizeBase200,
    },
    statusItem: {
        display: "flex",
        alignItems: "center",
        gap: tokens.spacingHorizontalXS,
    },
    statusSuccess: {
        color: tokens.colorPaletteGreenForeground1,
    },
    statusError: {
        color: tokens.colorPaletteRedForeground2,
    },
    connectionIconConnected: {
        color: tokens.colorPaletteGreenForeground1,
        fontSize: "16px",
    },
    connectionIconDisconnected: {
        color: tokens.colorNeutralForeground3,
        fontSize: "16px",
    },
});

export function App(): JSX.Element {
    const styles = useStyles();
    const theme = useThemeSync();

    const {
        activeTab,
        setActiveTab,
        settingsPanelOpen,
        importModalOpen,
        schemaNameManuallyEdited,
        displayNameDirty,
        setSchemaNameManuallyEdited,
        setDisplayNameDirty,
        openSettings,
        closeSettings,
        openImport,
        closeImport,
    } = usePageOrchestration();
    const { connection, isLoading } = useConnection();
    const { settings, updateSettings, resetSettings, isLoading: settingsLoading } = useSettings();
    const { state, actions } = useOptionSetBuilder(settings.validateBlankTranslationRows, settings.autoGenerateCode, settings.autoGenerateDebounceMs);
    // Recreate the service on connection change; clearCache drops stale data from the previous environment
    const metadataService = useMemo(
        () => {
            const svc = new DataverseMetadataService(window.dataverseAPI);
            svc.clearCache();
            return svc;
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [connection]
    );
    const { isGridActive, activate: activateGrid, deactivate: deactivateGrid } = useGridActiveState(state.draft.operation);
    // Bumped when an option set is created so the sidebar picker reloads its list
    const [globalOptionSetsVersion, setGlobalOptionSetsVersion] = useState(0);
    const saveLoadHook = useSaveLoad(state.draft, state.issues, connection, state.dirtyRowIds, state.loadedOptionValues, state.baselineRows, state.baselineProperties, actions, metadataService, {
        onGlobalOptionSetsChanged: (selected) => {
            setGlobalOptionSetsVersion((version) => version + 1);
            actions.updateMetadataSelection({ selectedGlobalOptionSetName: selected });
        },
    });

    const { hasValidated, setHasValidated } = useHasValidated(state.draft);
    const handleCodesResolved = useCallback((codes: number[]) => actions.setAvailableLanguageCodes(codes), [actions]);
    const { availableLanguageCodes, envBaseLanguage } = useEnvironmentLanguages(connection, metadataService, handleCodesResolved);
    const syncDefaultLanguageCode = useCallback((code: number) => actions.setField("defaultLanguageCode", code), [actions]);
    useDefaultLanguageSync(settings.defaultLanguageCode, settingsLoading, syncDefaultLanguageCode);
    useImportWarningNotification(state.importWarnings);
    const setSchemaNameField = useCallback((value: string) => actions.setField("optionSetSchemaName", value), [actions]);
    useAutoSchemaName(state.draft, schemaNameManuallyEdited, setSchemaNameField);

    const handleValidate = useCallback((): void => {
        setActiveTab("builder");
        setHasValidated(true);
        if (state.issues.length === 0) {
            void window.toolboxAPI?.utils?.showNotification?.({ title: "Validation passed", body: "No validation issues found.", type: "success", duration: 3000 });
        } else {
            const errors = state.issues.filter((issue) => issue.severity === "error").length;
            const warnings = state.issues.length - errors;
            void window.toolboxAPI?.utils?.showNotification?.({
                title: errors > 0 ? "Validation failed" : "Validation passed with warnings",
                body: `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}.`,
                type: errors > 0 ? "error" : "warning",
                duration: 4000,
            });
        }
    }, [setActiveTab, setHasValidated, state.issues]);

    const [reviewOpen, setReviewOpen] = useState(false);
    // An existing option set with nothing changed has nothing to save
    const nothingToSave = state.draft.operation === "update" && !state.hasUnsavedChanges;
    // The primary button marks the next step: Validate until it has run, then Save (neither while no option set is open)
    const validateIsNext = isGridActive && !hasValidated && !nothingToSave;
    const { handleSave } = saveLoadHook.handlers;
    // Every save goes through the review: PPTB policy requires a preview and confirmation before schema changes
    const handleSaveClick = useCallback(() => {
        if (hasValidated) setReviewOpen(true);
    }, [hasValidated]);
    const handleReviewConfirm = useCallback(() => {
        setReviewOpen(false);
        void handleSave();
    }, [handleSave]);

    // Values rows without one will receive on save (same assignment the save uses)
    const autoValues = useMemo(() => assignOptionValues(state.draft.rows, state.draft.optionValuePrefix, state.loadedOptionValues), [state.draft.rows, state.draft.optionValuePrefix, state.loadedOptionValues]);

    const singleLanguageMode = availableLanguageCodes.length <= 1;

    const connectionText = connection?.name ?? (isLoading ? "Checking connection\u2026" : "No active Dataverse connection.");

    const [codeFormat, setCodeFormat] = useState<CodeFormat>("json");

    const handleOpenInPowerApps = useCallback(async () => {
        try {
            const environmentId = await metadataService.getEnvironmentId();
            const url = state.draft.scope === "local" ? tableUrl(environmentId, await metadataService.getEntityMetadataId(state.draft.entityLogicalName)) : solutionOptionSetsUrl(environmentId, state.metadataSelection.solutionId);
            await window.toolboxAPI.utils.openInConnectionBrowser(url);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to open the browser.";
            window.toolboxAPI?.utils?.showNotification?.({
                title: "Open in Browser failed",
                body: msg,
                type: "error",
                duration: 5000,
            });
        }
    }, [metadataService, state.draft.scope, state.draft.entityLogicalName, state.metadataSelection.solutionId]);

    const actionButtons = useMemo(() => {
        const buttons: Array<{ key: string; element: JSX.Element; alignEnd?: boolean }> = [];

        // Validate and Save act on the Builder; the Code tab only offers its own actions
        if (activeTab === "code") {
            if (isGridActive) {
                buttons.push({
                    key: "code-actions",
                    element: <CodeTabActions codeText={state.codeText} draft={state.draft} outputFormat={codeFormat} schemaName={state.draft.optionSetSchemaName} onApplyCode={actions.syncFromCode} />,
                });
            }
            return buttons;
        }

        if (activeTab === "builder" && !isGlobalChoiceColumn(state.draft)) {
            buttons.push({
                key: "import",
                element: (
                    <Button key="import" size="small" icon={<ArrowImportRegular />} onClick={openImport} title="Import option values" aria-label="Import option values">
                        Import
                    </Button>
                ),
            });
        }

        if (state.draft.operation === "update") {
            buttons.push({
                key: "open-in-power-apps",
                alignEnd: true,
                element: (
                    <Tooltip key="open-in-power-apps" content="Open in the browser" relationship="description">
                        <Button size="small" icon={<OpenRegular />} onClick={() => void handleOpenInPowerApps()}>
                            Open in Browser
                        </Button>
                    </Tooltip>
                ),
            });
        }

        buttons.push({
            key: "validate",
            alignEnd: true,
            element: (
                <Button key="validate" appearance={validateIsNext ? "primary" : "secondary"} size="small" onClick={handleValidate}>
                    Validate
                </Button>
            ),
        });

        buttons.push({
            key: "save",
            alignEnd: true,
            element: (
                <Tooltip key="save" content={!saveLoadHook.computed.canSave ? saveLoadHook.computed.saveTooltip : nothingToSave ? "No changes to publish" : !hasValidated ? "Validate before publishing" : saveLoadHook.computed.saveTooltip} relationship="description">
                    {/* disabledFocusable keeps hover and focus, so the tooltip can say why the button is off */}
                    <Button appearance={hasValidated ? "primary" : "secondary"} size="small" onClick={handleSaveClick} disabledFocusable={saveLoadHook.computed.saveButtonDisabled || nothingToSave || !hasValidated}>
                        {saveLoadHook.computed.saveButtonLabel}
                    </Button>
                </Tooltip>
            ),
        });

        return buttons;
    }, [
        activeTab,
        isGridActive,
        codeFormat,
        state.codeText,
        state.draft,
        actions.syncFromCode,
        handleValidate,
        handleOpenInPowerApps,
        openImport,
        saveLoadHook.computed.saveButtonDisabled,
        saveLoadHook.computed.saveButtonLabel,
        saveLoadHook.computed.saveTooltip,
        handleSaveClick,
        nothingToSave,
        hasValidated,
        validateIsNext,
        saveLoadHook.computed.canSave,
    ]);

    const handleGlobalOptionSetLoaded = useCallback(
        (detail: Parameters<typeof saveLoadHook.handlers.handleLoadConfirm>[0]) => {
            saveLoadHook.handlers.handleLoadConfirm(detail);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [saveLoadHook.handlers]
    );
    const handleLocalChoiceLoaded = useCallback(
        (detail: Parameters<typeof saveLoadHook.handlers.handleLocalChoiceConfirm>[0]) => {
            saveLoadHook.handlers.handleLocalChoiceConfirm(detail);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [saveLoadHook.handlers]
    );

    const handleEditGlobalChoice = useCallback(async () => {
        const name = state.draft.globalOptionSetName;
        if (!name) return;
        try {
            const detail = await metadataService.getGlobalOptionSetDetail(name);
            actions.updateMetadataSelection({
                entityLogicalName: null,
                entityDisplayName: null,
                attributeLogicalName: null,
                attributeDisplayName: null,
                attributeSchemaName: null,
                selectedGlobalOptionSetName: name,
            });
            saveLoadHook.handlers.handleLoadConfirm(detail);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load the global choice.";
            window.toolboxAPI?.utils?.showNotification?.({
                title: "Open global choice failed",
                body: msg,
                type: "error",
                duration: 5000,
            });
        }
    }, [actions, metadataService, saveLoadHook.handlers, state.draft.globalOptionSetName]);

    // resetDraft keeps the sidebar's publisher / solution so the next option set starts with the same context
    const handleNew = useCallback(() => {
        actions.resetDraft();
        setSchemaNameManuallyEdited(false);
        setDisplayNameDirty(false);
        setHasValidated(false);
        activateGrid();
    }, [actions, activateGrid, setHasValidated, setSchemaNameManuallyEdited, setDisplayNameDirty]);

    const handleResetDraft = useCallback(() => {
        actions.resetDraft();
        setSchemaNameManuallyEdited(false);
        setDisplayNameDirty(false);
        setHasValidated(false);
        deactivateGrid();
    }, [actions, deactivateGrid, setHasValidated, setSchemaNameManuallyEdited, setDisplayNameDirty]);

    const handleImport = useCallback(
        (text: string, extension: string) => {
            const outcome = actions.importFromText(text, extension);
            // Importing with nothing open starts a new option set from the imported rows
            if (outcome.ok) activateGrid();
            return outcome;
        },
        [actions, activateGrid]
    );

    const handleDisplayNameChange = useCallback(
        (value: string): void => {
            setDisplayNameDirty(true);
            actions.setField("displayName", value);
            if (!schemaNameManuallyEdited && state.draft.publisherPrefix && state.draft.operation !== "update") {
                actions.setField("optionSetSchemaName", deriveEntityName(state.draft.publisherPrefix, value));
            }
        },
        [actions, schemaNameManuallyEdited, state.draft.publisherPrefix, state.draft.operation, setDisplayNameDirty]
    );

    const handleSchemaNameChange = useCallback(
        (value: string): void => {
            setSchemaNameManuallyEdited(true);
            actions.setField("optionSetSchemaName", value);
        },
        [actions, setSchemaNameManuallyEdited]
    );

    // useAutoSchemaName above handles publisher-prefix changes; no effect needed here

    const getFieldError = useCallback(
        (fieldPath: string): string | undefined => {
            if (!hasValidated) return undefined;
            if (fieldPath === "displayName" && !displayNameDirty) return undefined;
            return state.issues.find((issue) => issue.fieldPath === fieldPath)?.message;
        },
        [hasValidated, displayNameDirty, state.issues]
    );

    // Top Reload: re-reads the open option set into the grid. Asks first when that discards edits.
    const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false);
    const { handleReload } = saveLoadHook.handlers;
    const reloadDisabled = state.draft.operation !== "update" || !connection || saveLoadHook.state.status === "saving" || saveLoadHook.state.status === "loading";
    const handleReloadClick = useCallback(() => {
        if (state.hasUnsavedChanges) setReloadConfirmOpen(true);
        else void handleReload();
    }, [handleReload, state.hasUnsavedChanges]);
    const handleReloadConfirm = useCallback(() => {
        setReloadConfirmOpen(false);
        void handleReload();
    }, [handleReload]);

    return (
        <FluentProvider theme={theme}>
            <div className={styles.root}>
                <div className={styles.body}>
                    <SidebarPanel
                        draft={state.draft}
                        metadataSelection={state.metadataSelection}
                        isGridActive={isGridActive}
                        hasUnsavedChanges={state.hasUnsavedChanges}
                        connection={connection}
                        isLoading={isLoading}
                        showSystemOptionSets={settings.showSystemOptionSets}
                        settingsLoading={settingsLoading}
                        onToggleShowSystemOptionSets={(v) => void updateSettings({ showSystemOptionSets: v })}
                        getFieldError={getFieldError}
                        onSetField={actions.setField}
                        onUpdateMetadataSelection={actions.updateMetadataSelection}
                        onResetDraft={handleResetDraft}
                        onDisplayNameChange={handleDisplayNameChange}
                        onSchemaNameChange={handleSchemaNameChange}
                        onNew={handleNew}
                        metadataService={metadataService}
                        onGlobalOptionSetLoaded={handleGlobalOptionSetLoaded}
                        onLocalChoiceLoaded={handleLocalChoiceLoaded}
                        validationIssues={hasValidated ? state.issues : []}
                        onIssueClick={(issue) => {
                            if (issue.rowId) {
                                document.getElementById(`row-${issue.rowId}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                            }
                        }}
                        globalOptionSetsVersion={globalOptionSetsVersion}
                    />

                    <main className={styles.main} aria-label="Option set editor">
                        <TabNavigation activeTab={activeTab} onTabChange={setActiveTab} onOpenSettings={openSettings} />

                        <ActionBar actionButtons={actionButtons} onReloadOptionSet={handleReloadClick} reloadDisabled={reloadDisabled} />

                        <div className={styles.tabContent}>
                            {isGridActive ? (
                                activeTab === "builder" ? (
                                    <BuilderTab
                                        draft={state.draft}
                                        onAddRow={actions.addRow}
                                        onRemoveRow={actions.removeRow}
                                        onUpdateRow={actions.updateRow}
                                        onReorderRows={actions.reorderRows}
                                        validationIssues={state.issues}
                                        sortLanguagesByCode={settings.sortLanguagesByCode}
                                        hasValidated={hasValidated}
                                        visibleLanguageCodes={settings.visibleLanguageCodes}
                                        availableLanguageCodes={availableLanguageCodes}
                                        apiErrorRowIds={state.apiErrorRowIds}
                                        apiSuccessRowIds={state.apiSuccessRowIds}
                                        singleLanguageMode={singleLanguageMode}
                                        hideRowAdvancedProperties={settings.hideRowAdvancedProperties}
                                        autoExpandSubrowsOnAdd={settings.autoExpandSubrowsOnAdd}
                                        autoAddAllLanguagesOnAdd={settings.autoAddAllLanguagesOnAdd}
                                        validateBlankTranslationRows={settings.validateBlankTranslationRows}
                                        autoAddAllLanguages={settings.autoAddAllLanguages}
                                        autoAddEnglishSubrow={settings.primaryLanguageMode === "environmentDefault" && settings.autoAddEnglishSubrow}
                                        dirtyRowIds={state.dirtyRowIds}
                                        autoValues={autoValues}
                                        changeSet={state.changeSet}
                                        onRestoreRow={actions.restoreRow}
                                        reorderingAlwaysOn={settings.reorderingAlwaysOn}
                                        onEditGlobalChoice={() => void handleEditGlobalChoice()}
                                    />
                                ) : (
                                    <CodeTab
                                        codeText={state.codeText}
                                        codeError={state.codeError}
                                        onCodeChange={actions.setCodeText}
                                        draft={state.draft}
                                        outputFormat={codeFormat}
                                        onOutputFormatChange={setCodeFormat}
                                    />
                                )
                            ) : (
                                <EmptyState title="No option set selected" description="Select an existing option set from the sidebar, or click New to start creating one." />
                            )}
                        </div>
                    </main>
                </div>

                <StatusBar connection={connection} isLoading={isLoading} connectionText={connectionText} rowCount={state.draft.rows.length} />

                <SettingsPanel
                    isOpen={settingsPanelOpen}
                    onClose={closeSettings}
                    settings={settings}
                    onUpdateSettings={updateSettings}
                    onResetSettings={resetSettings}
                    availableLanguageCodes={availableLanguageCodes}
                    envBaseLanguage={envBaseLanguage}
                />

                <ImportModal open={importModalOpen} onClose={closeImport} onImport={handleImport} onClearWarnings={actions.clearImportWarnings} warnings={state.importWarnings} />

                <SaveReviewDialog
                    open={reviewOpen}
                    draft={state.draft}
                    changeSet={state.changeSet}
                    connection={connection}
                    entityDisplayName={state.metadataSelection.entityDisplayName}
                    onRevertRow={actions.revertRow}
                    onRestoreRow={actions.restoreRow}
                    onRevertOrder={actions.revertOrder}
                    onRevertProperties={actions.revertProperties}
                    onConfirm={handleReviewConfirm}
                    onCancel={() => setReviewOpen(false)}
                />

                <ConfirmDialog
                    open={reloadConfirmOpen}
                    title="Reload option set"
                    message={`Reload "${state.draft.displayName || state.draft.optionSetSchemaName}" from Dataverse? Your unsaved changes in the grid will be discarded.`}
                    confirmLabel="Discard"
                    confirmIntent="danger"
                    cancelLabel="Cancel"
                    onConfirm={handleReloadConfirm}
                    onCancel={() => setReloadConfirmOpen(false)}
                />

                <SaveProgressDialog open={saveLoadHook.progress.open} finished={saveLoadHook.progress.finished} steps={saveLoadHook.progress.steps} onClose={saveLoadHook.handlers.closeProgress} />

                <ConflictDialog
                    open={saveLoadHook.state.conflictDialog.open}
                    addedRemotely={saveLoadHook.state.conflictDialog.addedRemotely}
                    removedRemotely={saveLoadHook.state.conflictDialog.removedRemotely}
                    onConfirm={saveLoadHook.handlers.confirmOverwrite}
                    onCancel={saveLoadHook.handlers.cancelConflict}
                />
            </div>
        </FluentProvider>
    );
}

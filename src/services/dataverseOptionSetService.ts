import { DEFAULT_LANGUAGE_CODE } from "../constants.ts";
import { OptionSetOperationError } from "../models/optionSetErrors";
import { isStateColumn, isStatusColumn } from "../models/optionSetModels";
import type { OptionDraftRow, OptionSetDraft, OptionSetOperationResult, OptionSetProperties, SaveStepReporter } from "../models/optionSetModels";
import { changedProperties } from "../utils/changeSet";
import { globalOptionSetPath, toLogicalName } from "../utils/deriveEntityName";
import { findStatusChanges, findValueOwnerConflicts } from "../utils/loadedOptionGuards";
import { assignOptionValues } from "../utils/optionValues";

// Returns a plain serializable Label object; avoids non-cloneable PPTB-internal objects from buildLabel().
function plainLabel(text: string, languageCode: number = DEFAULT_LANGUAGE_CODE): Record<string, unknown> {
    const entry = {
        "@odata.type": "Microsoft.Dynamics.CRM.LocalizedLabel",
        Label: text,
        LanguageCode: languageCode,
    };
    return {
        "@odata.type": "Microsoft.Dynamics.CRM.Label",
        LocalizedLabels: [entry],
        UserLocalizedLabel: entry,
    };
}

// UserLocalizedLabel must point to the default-language entry so Dataverse shows the
// correct label in the UI regardless of the user's language setting.
// Blank translations are omitted so an empty sub-row can never overwrite an existing translation.
function buildLabel(row: OptionDraftRow, defaultLanguageCode: number): DataverseAPI.Label {
    const populated = row.labels.filter((l) => l.label.trim().length > 0);
    const defaultEntry = populated.find((l) => l.languageCode === defaultLanguageCode) ?? populated[0];

    const localizedLabels: DataverseAPI.LocalizedLabel[] = populated.map((l) => ({
        "@odata.type": "Microsoft.Dynamics.CRM.LocalizedLabel" as const,
        Label: l.label,
        LanguageCode: l.languageCode,
    }));

    return {
        "@odata.type": "Microsoft.Dynamics.CRM.Label" as const,
        LocalizedLabels: localizedLabels,
        UserLocalizedLabel: defaultEntry
            ? {
                  "@odata.type": "Microsoft.Dynamics.CRM.LocalizedLabel" as const,
                  Label: defaultEntry.label,
                  LanguageCode: defaultEntry.languageCode,
              }
            : undefined,
    };
}

// clearedLanguageCodes get an explicit empty entry so a description removed in the grid is also removed in Dataverse.
function buildDescription(row: OptionDraftRow, defaultLanguageCode: number, clearedLanguageCodes: readonly number[] = []): DataverseAPI.Label | undefined {
    const withDesc = [...row.labels.filter((l) => l.description), ...clearedLanguageCodes.map((languageCode) => ({ languageCode, label: "", description: "" }))];
    if (withDesc.length === 0) return undefined;

    const defaultEntry = withDesc.find((l) => l.languageCode === defaultLanguageCode) ?? withDesc[0];

    return {
        "@odata.type": "Microsoft.Dynamics.CRM.Label" as const,
        LocalizedLabels: withDesc.map((l) => ({
            "@odata.type": "Microsoft.Dynamics.CRM.LocalizedLabel" as const,
            Label: l.description ?? "",
            LanguageCode: l.languageCode,
        })),
        UserLocalizedLabel: defaultEntry
            ? {
                  "@odata.type": "Microsoft.Dynamics.CRM.LocalizedLabel" as const,
                  Label: defaultEntry.description ?? "",
                  LanguageCode: defaultEntry.languageCode,
              }
            : undefined,
    };
}

// One entry of Options[]. A null Value lets Dataverse assign it.
function optionMetadata(row: OptionDraftRow, value: number | undefined, defaultLanguageCode: number): Record<string, unknown> {
    const option: Record<string, unknown> = { Value: value ?? null, Label: buildLabel(row, defaultLanguageCode) };
    const description = buildDescription(row, defaultLanguageCode);
    if (description) option.Description = description;
    if (row.color) option.Color = row.color;
    if (row.externalKey) option.ExternalValue = row.externalKey;
    if (row.hidden !== undefined) option.IsHidden = row.hidden;
    if (row.stateCode !== undefined) option.State = row.stateCode;
    if (row.defaultStatusCode !== undefined) option.DefaultStatus = row.defaultStatusCode;
    return option;
}

// The create request's body, which the JSON tab shows as well. An existing set or a local column is saved with one
// action per change, so for those this is the whole set in the same shape, not a request.
export function optionSetPayload(draft: OptionSetDraft): Record<string, unknown> {
    const isNew = draft.operation !== "update";
    const assignedValues = isNew ? assignOptionValues(draft.rows, draft.optionValuePrefix) : new Map<string, number>();
    const options = draft.rows.map((row) => optionMetadata(row, row.optionValue ?? assignedValues.get(row.rowId), draft.defaultLanguageCode));

    if (draft.scope === "local") {
        return { EntityLogicalName: draft.entityLogicalName, AttributeLogicalName: draft.attributeLogicalName, SchemaName: draft.optionSetSchemaName, Options: options };
    }
    return {
        "@odata.type": "Microsoft.Dynamics.CRM.OptionSetMetadata",
        Name: draft.optionSetSchemaName,
        DisplayName: plainLabel(draft.displayName, draft.defaultLanguageCode),
        Description: plainLabel(isNew ? draft.description || draft.displayName : draft.description, draft.defaultLanguageCode),
        OptionSetType: "Picklist",
        IsGlobal: true,
        Options: options,
    };
}

// What the user emptied on a loaded row. Omitted fields are left untouched by Dataverse, so clears must be sent explicitly.
interface ClearedFields {
    labelLanguages: number[];
    descriptionLanguages: number[];
    externalValue: boolean;
    color: boolean;
}

function findClearedFields(row: OptionDraftRow, baseline: OptionDraftRow | undefined): ClearedFields {
    const none: ClearedFields = { labelLanguages: [], descriptionLanguages: [], externalValue: false, color: false };
    if (!baseline) return none;
    const current = new Map(row.labels.map((l) => [l.languageCode, l]));
    return {
        labelLanguages: baseline.labels.filter((b) => b.label.trim() && !current.get(b.languageCode)?.label.trim()).map((b) => b.languageCode),
        descriptionLanguages: baseline.labels.filter((b) => b.description?.trim() && !current.get(b.languageCode)?.description?.trim()).map((b) => b.languageCode),
        externalValue: !!baseline.externalKey && !row.externalKey,
        color: !!baseline.color && !row.color,
    };
}

function normalizeError(error: unknown): string {
    if (error instanceof Error) return error.message;
    return "Unknown Dataverse error.";
}

// PPTB always sends Prefer: return=representation, and Dataverse leaves OData-EntityId out of that response, so
// createGlobalOptionSet throws this after a 2xx. Rejected requests carry the Dataverse error instead.
function isMissingEntityIdError(error: unknown): boolean {
    return error instanceof Error && error.message.includes("OData-EntityId");
}

type TargetDraft = Pick<OptionSetDraft, "scope" | "optionSetSchemaName" | "entityLogicalName" | "attributeLogicalName" | "globalOptionSetName" | "solutionUniqueName" | "attributeType">;

// Global sets are addressed by name. A local column backed by a global choice must be edited through that global set.
function targetParams(draft: TargetDraft): Record<string, unknown> {
    const optionSetName = draft.scope === "global" ? draft.optionSetSchemaName : draft.globalOptionSetName;
    if (optionSetName) return { OptionSetName: toLogicalName(optionSetName) };
    return { EntityLogicalName: draft.entityLogicalName, AttributeLogicalName: draft.attributeLogicalName };
}

function xmlEscape(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

// Publishes only what this draft touched. publishCustomizations() without a table runs PublishAllXml, which would
// also publish everyone else's pending changes, so a global option set is published by name through PublishXml.
export async function publishDraftTarget(draft: TargetDraft): Promise<void> {
    const optionSetName = draft.scope === "global" ? draft.optionSetSchemaName : draft.globalOptionSetName;
    if (!optionSetName) {
        await window.dataverseAPI.publishCustomizations(draft.entityLogicalName);
        return;
    }
    const entities = draft.scope === "local" && draft.entityLogicalName ? `<entities><entity>${xmlEscape(draft.entityLogicalName)}</entity></entities>` : "";
    await window.dataverseAPI.execute({
        operationName: "PublishXml",
        operationType: "action",
        parameters: { ParameterXml: `<importexportxml>${entities}<optionsets><optionset>${xmlEscape(toLogicalName(optionSetName))}</optionset></optionsets></importexportxml>` },
    });
}

async function globalOptionSetExists(name: string): Promise<boolean> {
    try {
        await window.dataverseAPI.queryData(globalOptionSetPath(name));
        return true;
    } catch {
        return false;
    }
}

type LabelLike = { UserLocalizedLabel?: { LanguageCode?: number } | null } | null | undefined;

// UpdateOptionSet is a PUT that replaces the whole definition, so the current one is read back and only the changed
// labels are swapped. Each label is written in the language it was shown in; MergeLabels keeps its other languages.
async function updateGlobalOptionSetProperties(
    draft: OptionSetDraft,
    changed: { displayName: boolean; description: boolean },
    solutionOptions: { solutionUniqueName: string } | undefined
): Promise<void> {
    const current = (await window.dataverseAPI.queryData(globalOptionSetPath(draft.optionSetSchemaName))) as unknown as Record<string, unknown>;
    const metadataId = current["MetadataId"];
    if (typeof metadataId !== "string") {
        throw new OptionSetOperationError(`Could not read option set "${draft.optionSetSchemaName}" to update its details.`, "UpdateOptionSet");
    }
    const languageOf = (label: unknown): number => (label as LabelLike)?.UserLocalizedLabel?.LanguageCode ?? draft.defaultLanguageCode;

    const definition: Record<string, unknown> = { ...current, "@odata.type": current["@odata.type"] ?? "Microsoft.Dynamics.CRM.OptionSetMetadata" };
    delete definition["@odata.context"];
    if (changed.displayName) definition.DisplayName = plainLabel(draft.displayName.trim(), languageOf(current["DisplayName"]));
    if (changed.description) definition.Description = plainLabel(draft.description.trim(), languageOf(current["Description"]));

    await window.dataverseAPI.updateGlobalOptionSet(metadataId, definition, { ...solutionOptions, mergeLabels: true });
}

function rowLabelFor(row: OptionDraftRow, defaultLanguageCode: number): string {
    return (row.labels.find((l) => l.languageCode === defaultLanguageCode)?.label || row.labels.find((l) => l.label.trim())?.label || "").trim();
}

function sameSequence(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}

export async function upsertOptionSet(
    draft: OptionSetDraft,
    dirtyRowIds?: ReadonlySet<string>,
    loadedOptionValues?: ReadonlySet<number>,
    baselineRows: readonly OptionDraftRow[] = [],
    onStep?: SaveStepReporter,
    baselineProperties: OptionSetProperties | null = null
): Promise<OptionSetOperationResult> {
    const solutionOptions = draft.solutionUniqueName ? { solutionUniqueName: draft.solutionUniqueName } : undefined;
    const persisted = loadedOptionValues ?? new Set<number>();
    const warnings: string[] = [];

    // Reports a step as running, then done / failed once `work` settles; errors propagate to the caller
    let stepCounter = 0;
    const runStep = async <T,>(label: string, work: () => Promise<T>, doneDetail?: (result: T) => string | undefined): Promise<T> => {
        const id = `step-${(stepCounter += 1)}`;
        onStep?.({ id, label, status: "running" });
        try {
            const result = await work();
            onStep?.({ id, label, status: "done", detail: doneDetail?.(result) });
            return result;
        } catch (error) {
            onStep?.({ id, label, status: "failed", detail: normalizeError(error) });
            throw error;
        }
    };

    // Rows are matched to Dataverse options by value. Stop before any write if that would put a row's changes on
    // a different option, or move a status reason to another Status (Dataverse would silently keep the old one).
    if (draft.operation === "update" && baselineRows.length > 0) {
        const nameOf = (row: OptionDraftRow): string => `"${rowLabelFor(row, draft.defaultLanguageCode) || "unnamed"}" (${row.optionValue})`;
        const conflicts = findValueOwnerConflicts(draft.rows, baselineRows);
        if (conflicts.length > 0) {
            const first = conflicts[0];
            throw new OptionSetOperationError(
                `Nothing was saved: ${nameOf(first.owner)} is already in use, so the save would overwrite it.${conflicts.length > 1 ? ` (${conflicts.length - 1} more)` : ""}`,
                "UpdateOptionValue"
            );
        }
        const statusChanges = isStatusColumn(draft) ? findStatusChanges(draft.rows, baselineRows) : [];
        if (statusChanges.length > 0) {
            const first = statusChanges[0];
            const more = statusChanges.length > 1 ? ` (${statusChanges.length - 1} more)` : "";
            throw new OptionSetOperationError(
                first.reusesValue
                    ? `Nothing was saved: ${nameOf(first.loaded)} is still in use as a status reason under another Status.${more}`
                    : `Nothing was saved: ${nameOf(first.loaded)} can't be moved to another Status. Dataverse can't change the Status of an existing status reason.${more}`,
                "UpdateOptionValue"
            );
        }
    }

    // Rows without a value get one from the publisher's range; if the prefix is unknown Dataverse assigns it.
    const assignedValues = assignOptionValues(draft.rows, draft.optionValuePrefix, persisted);

    // ── CREATE global: the set and its options go in one request ──
    // Dataverse caches metadata, so a set it just created can 404 for about 30 seconds. Inserting the options
    // one by one would depend on the new set being found inside that window.
    const isNewGlobalSet = draft.scope === "global" && draft.operation === "create";
    if (isNewGlobalSet) {
        const alreadyExists = await runStep(`Checking whether "${draft.optionSetSchemaName}" already exists`, () => globalOptionSetExists(draft.optionSetSchemaName), (exists) =>
            exists ? "Already exists" : "Does not exist yet"
        );
        if (alreadyExists) {
            throw new OptionSetOperationError(`A global option set named "${draft.optionSetSchemaName}" already exists. Select it in the sidebar to edit it instead.`, "CreateGlobalOptionSet");
        }

        const optionCount = `${draft.rows.length} ${draft.rows.length === 1 ? "option" : "options"}`;
        await runStep(`Creating option set "${draft.optionSetSchemaName}" with ${optionCount}`, async () => {
            try {
                await window.dataverseAPI.createGlobalOptionSet(optionSetPayload(draft), solutionOptions);
            } catch (createError) {
                if (!isMissingEntityIdError(createError)) throw createError;
            }
        });
    }

    // Display name / description of an existing global set. Runs before any option change, so a failure here
    // stops the save with nothing written yet.
    const changed = draft.scope === "global" && draft.operation === "update" ? changedProperties(baselineProperties, draft) : { displayName: false, description: false };
    const propertiesUpdated = changed.displayName || changed.description;
    if (propertiesUpdated) {
        const what = [changed.displayName ? "display name" : null, changed.description ? "description" : null].filter(Boolean).join(" and ");
        await runStep(`Updating option set ${what}`, () => updateGlobalOptionSetProperties(draft, changed, solutionOptions));
    }

    const target = targetParams(draft);

    const isState = isStateColumn(draft);
    const isStatus = isStatusColumn(draft);

    const operationRows: OptionSetOperationResult["rows"] = isNewGlobalSet
        ? draft.rows.map((row) => ({ rowId: row.rowId, optionValue: row.optionValue ?? assignedValues.get(row.rowId), status: "created", message: "Option created." }))
        : [];
    let created = operationRows.length;
    let updated = 0;
    let skipped = 0;
    let deleted = 0;
    let failed = 0;

    const finalValues: Array<number | undefined> = [];
    const insertedValues: number[] = [];

    for (const row of isNewGlobalSet ? [] : draft.rows) {
        const requestedValue = row.optionValue ?? assignedValues.get(row.rowId);
        const isPersistedRow = row.optionValue !== undefined && persisted.has(row.optionValue);
        let finalValue = requestedValue;
        const baselineRow = isPersistedRow ? baselineRows.find((b) => b.optionValue === row.optionValue) : undefined;
        const cleared = findClearedFields(row, baselineRow);

        try {
            if (draft.operation === "update" && isPersistedRow && dirtyRowIds && !dirtyRowIds.has(row.rowId)) {
                skipped += 1;
                finalValues.push(finalValue);
                operationRows.push({ rowId: row.rowId, optionValue: finalValue, status: "skipped", message: "Row unchanged." });
                continue;
            }

            const params: Record<string, unknown> = {
                ...target,
                Label: buildLabel(row, draft.defaultLanguageCode),
            };
            if (requestedValue !== undefined) params.Value = requestedValue;
            const description = buildDescription(row, draft.defaultLanguageCode, cleared.descriptionLanguages);
            if (description) params.Description = description;
            // InsertStatusValue and UpdateStateValue don't take the same parameters as the option value actions
            if (!isState && !isStatus) {
                if (row.externalKey) params.ExternalValue = row.externalKey;
                else if (cleared.externalValue) params.ExternalValue = "";
                if (row.hidden !== undefined) params.IsHidden = row.hidden;
            }
            // A status reason is updated with UpdateOptionValue, which takes IsHidden. Sent only when it changed,
            // so a status reason whose Hidden flag wasn't touched gets the same request as before.
            const statusHiddenChanged = isStatus && !!row.hidden !== !!baselineRow?.hidden;
            if (isStatus && isPersistedRow && statusHiddenChanged) params.IsHidden = !!row.hidden;
            if (isState) {
                if (row.defaultStatusCode !== baselineRow?.defaultStatusCode) params.DefaultStatusCode = row.defaultStatusCode;
            } else {
                if (row.color) params.Color = row.color;
                else if (cleared.color) params.Color = "";
                if (draft.solutionUniqueName) params.SolutionUniqueName = draft.solutionUniqueName;
            }

            const rowName = rowLabelFor(row, draft.defaultLanguageCode) || (requestedValue !== undefined ? `value ${requestedValue}` : "new option");
            const callInsert = (): Promise<Record<string, unknown>> =>
                isStatus
                    ? window.dataverseAPI.execute({ operationName: "InsertStatusValue", operationType: "action", parameters: { ...params, StateCode: row.stateCode } })
                    : window.dataverseAPI.insertOptionValue(params);
            const callUpdate = (mergeLabels: boolean): Promise<Record<string, unknown>> =>
                isState
                    ? window.dataverseAPI.execute({ operationName: "UpdateStateValue", operationType: "action", parameters: { ...params, MergeLabels: mergeLabels } })
                    : window.dataverseAPI.updateOptionValue({ ...params, MergeLabels: mergeLabels });
            const insert = async (): Promise<void> => {
                const response = await runStep(`Creating option "${rowName}"`, callInsert, (r) => {
                    const assigned = r?.["NewOptionValue"];
                    return typeof assigned === "number" ? `Value ${assigned}` : requestedValue !== undefined ? `Value ${requestedValue}` : undefined;
                });
                const newValue = response?.["NewOptionValue"];
                if (requestedValue === undefined && typeof newValue === "number") finalValue = newValue;
                created += 1;
                if (finalValue !== undefined) insertedValues.push(finalValue);
                operationRows.push({ rowId: row.rowId, optionValue: finalValue, status: "created", message: "Option created." });

                // InsertStatusValue has no IsHidden, so a new hidden status reason is hidden with a second call.
                // The reason exists by now: a failure here is a warning, since failing the row would make a retry insert it again.
                if (isStatus && row.hidden) {
                    const hiddenValue = finalValue;
                    if (hiddenValue === undefined) {
                        warnings.push(`"${rowName}" was created but not hidden: Dataverse didn't return its value. Hide it in the maker portal.`);
                        return;
                    }
                    try {
                        await runStep(`Hiding option "${rowName}"`, () =>
                            window.dataverseAPI.updateOptionValue({ ...target, Value: hiddenValue, IsHidden: true, MergeLabels: true, ...(draft.solutionUniqueName ? { SolutionUniqueName: draft.solutionUniqueName } : {}) })
                        );
                    } catch (hideError) {
                        warnings.push(`"${rowName}" was created but not hidden: ${normalizeError(hideError)}`);
                    }
                }
            };
            const update = async (): Promise<void> => {
                // MergeLabels keeps languages missing from Label/Description, so a removed translation needs a full replace.
                // Label and Description are both sent in full, so replacing drops only what was cleared.
                await runStep(`Updating option "${rowName}"`, () => callUpdate(cleared.labelLanguages.length === 0));
                updated += 1;
                operationRows.push({ rowId: row.rowId, optionValue: finalValue, status: "updated", message: "Option updated." });
            };

            // An existing option is updated; anything not yet in Dataverse is a new option and must be inserted.
            if (draft.operation === "update" && isPersistedRow) await update();
            else await insert();
        } catch (rowError) {
            failed += 1;
            operationRows.push({ rowId: row.rowId, optionValue: finalValue, status: "failed", message: normalizeError(rowError) });
        }
        finalValues.push(finalValue);
    }

    // Delete option values that were removed from the draft
    if (persisted.size > 0) {
        const currentValues = new Set(draft.rows.map((r) => r.optionValue).filter((v): v is number => v !== undefined));
        // A changed value is saved as insert + delete; keep the old option if the new one could not be created
        const failedRowIds = new Set(operationRows.filter((r) => r.status === "failed").map((r) => r.rowId));
        const keptValues = new Set(baselineRows.filter((b) => b.optionValue !== undefined && failedRowIds.has(b.rowId)).map((b) => b.optionValue as number));
        for (const deletedValue of persisted) {
            if (currentValues.has(deletedValue) || keptValues.has(deletedValue)) continue;

            const deleteParams: Record<string, unknown> = { ...target, Value: deletedValue };
            if (draft.solutionUniqueName) deleteParams.SolutionUniqueName = draft.solutionUniqueName;

            try {
                await runStep(`Deleting option value ${deletedValue}`, () => window.dataverseAPI.deleteOptionValue(deleteParams));
                deleted += 1;
                operationRows.push({ rowId: `deleted-${deletedValue}`, optionValue: deletedValue, status: "deleted", message: "Option deleted." });
            } catch (deleteError) {
                failed += 1;
                operationRows.push({ rowId: `deleted-${deletedValue}`, optionValue: deletedValue, status: "failed", message: `Delete failed: ${normalizeError(deleteError)}` });
            }
        }
    }

    // Reordering: Dataverse appends new options and keeps existing ones in load order, so only call
    // OrderOption when the grid order differs from that expected order. Status (statecode) values can't be reordered.
    if (draft.operation === "update" && !isState && failed === 0 && finalValues.length > 0 && finalValues.every((v): v is number => v !== undefined)) {
        const currentValues = new Set(finalValues);
        const expectedOrder = [...[...persisted].filter((v) => currentValues.has(v)), ...insertedValues];
        if (!sameSequence(finalValues, expectedOrder)) {
            try {
                await runStep("Applying option order", () =>
                    window.dataverseAPI.orderOption({ ...target, Values: finalValues, ...(draft.solutionUniqueName ? { SolutionUniqueName: draft.solutionUniqueName } : {}) })
                );
            } catch (orderError) {
                warnings.push(`Option order was not applied: ${normalizeError(orderError)}`);
            }
        }
    }

    // Publish so all changes become active in Dataverse. The writes above already went through, so a publish
    // failure is a warning: throwing would hide the created rows and make a retry insert them a second time.
    try {
        await runStep("Publishing changes", () => publishDraftTarget(draft));
    } catch (publishError) {
        warnings.push(`Changes were saved but not published: ${normalizeError(publishError)}. Publish customizations in Dataverse to make them active.`);
    }

    return { summary: { created, updated, skipped, deleted, failed }, rows: operationRows, warnings, propertiesUpdated };
}

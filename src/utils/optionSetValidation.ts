import {
  DEFAULT_LANGUAGE_CODE,
  MAX_OPTION_VALUE,
  MIN_OPTION_VALUE,
} from "../constants";
import { isStateColumn, isStatusColumn } from "../models/optionSetModels";
import type {
  OptionDraftRow,
  OptionSetDraft,
  ValidationIssue,
} from "../models/optionSetModels";
import { findStatusChanges, findValueOwnerConflicts } from "./loadedOptionGuards";

function defaultLabelOf(row: OptionDraftRow, defaultLanguageCode: number): string {
  const entry = row.labels.find((l) => l.languageCode === defaultLanguageCode && l.label.trim()) ?? row.labels.find((l) => l.label.trim());
  return entry?.label.trim() || `value ${row.optionValue ?? "?"}`;
}

function hasLabelForLanguage(
  row: OptionDraftRow,
  languageCode: number,
): boolean {
  return row.labels.some(
    (entry) =>
      entry.languageCode === languageCode && entry.label.trim().length > 0,
  );
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function isOptionValue(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_OPTION_VALUE && value <= MAX_OPTION_VALUE;
}

// Dataverse API hard limits for metadata strings
const MAX_LABEL_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 255;
const MAX_SCHEMA_NAME_LENGTH = 100;
const MAX_DISPLAY_NAME_LENGTH = 100;

export function validateOptionSetDraft(
  draft: OptionSetDraft,
  availableLanguageCodes?: number[],
  options?: {
    validateBlankTranslationRows?: boolean;
    /** Option values that exist in Dataverse, in Dataverse order */
    loadedOptionValues?: ReadonlySet<number>;
    /** Rows as loaded from Dataverse, to catch edits that would land on a different option */
    baselineRows?: readonly OptionDraftRow[];
  },
): ValidationIssue[] {
  const validateBlanks = options?.validateBlankTranslationRows ?? true;
  const issues: ValidationIssue[] = [];

  if (!draft.optionSetSchemaName.trim()) {
    issues.push({
      code: "MISSING_SCHEMA_NAME",
      severity: "error",
      message: "Option set schema name is required.",
      fieldPath: "optionSetSchemaName",
    });
  }

  if (!draft.displayName.trim()) {
    issues.push({
      code: "MISSING_DISPLAY_NAME",
      severity: "error",
      message: "Display name is required.",
      fieldPath: "displayName",
    });
  } else if (draft.displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    issues.push({
      code: "DISPLAY_NAME_TOO_LONG",
      severity: "error",
      message: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer (currently ${draft.displayName.length}).`,
      fieldPath: "displayName",
    });
  }

  if (draft.optionSetSchemaName.trim().length > MAX_SCHEMA_NAME_LENGTH) {
    issues.push({
      code: "SCHEMA_NAME_TOO_LONG",
      severity: "error",
      message: `Schema name must be ${MAX_SCHEMA_NAME_LENGTH} characters or fewer (currently ${draft.optionSetSchemaName.trim().length}).`,
      fieldPath: "optionSetSchemaName",
    });
  }

  if (draft.scope === "local") {
    if (!draft.entityLogicalName.trim()) {
      issues.push({
        code: "MISSING_ENTITY_LOGICAL_NAME",
        severity: "error",
        message: "Entity logical name is required for local option sets.",
        fieldPath: "entityLogicalName",
      });
    }

    if (!draft.attributeLogicalName.trim()) {
      issues.push({
        code: "MISSING_ATTRIBUTE_LOGICAL_NAME",
        severity: "error",
        message: "Attribute logical name is required for local option sets.",
        fieldPath: "attributeLogicalName",
      });
    }
  }

  // SolutionUniqueName is optional on every Dataverse call: a new global option set always lands in the Default
  // Solution, and naming a solution adds it there too. UpdateStateValue takes no solution at all.
  if (!draft.solutionUniqueName.trim() && !isStateColumn(draft)) {
    issues.push({
      code: "MISSING_SOLUTION",
      severity: "warning",
      message:
        draft.scope === "global" && draft.operation === "create"
          ? "No solution selected. The new option set will only be in the Default Solution."
          : "Solution unique name is recommended for predictable solution layering.",
      fieldPath: "solutionUniqueName",
    });
  }

  if (!draft.publisherPrefix.trim()) {
    issues.push({
      code: "MISSING_PUBLISHER_PREFIX",
      severity: "warning",
      message:
        "Publisher prefix (text) is recommended for schema name generation.",
      fieldPath: "publisherPrefix",
    });
  }

  if (!draft.optionValuePrefix || draft.optionValuePrefix <= 0) {
    issues.push({
      code: "MISSING_OPTION_VALUE_PREFIX",
      severity: "warning",
      message:
        "Option value prefix (number) is recommended for deterministic option values.",
      fieldPath: "optionValuePrefix",
    });
  }

  if (!draft.rows.length) {
    issues.push({
      code: "NO_ROWS",
      severity: "error",
      message: "At least one option row is required.",
      fieldPath: "rows",
    });
  }

  if (isStateColumn(draft) && draft.operation === "update" && options?.loadedOptionValues) {
    const loaded = [...options.loadedOptionValues];
    if (draft.rows.length !== loaded.length || draft.rows.some((row, index) => row.optionValue !== loaded[index])) {
      issues.push({
        code: "STATE_VALUES_FIXED",
        severity: "error",
        message: "Status values are fixed in Dataverse: they can't be added, removed, reordered or renumbered.",
        fieldPath: "rows",
      });
    }
  }

  if (isStatusColumn(draft)) {
    for (const state of draft.relatedOptions ?? []) {
      if (!draft.rows.some((row) => row.stateCode === state.value)) {
        issues.push({
          code: "STATE_WITHOUT_REASON",
          severity: "error",
          message: `Status "${state.label}" must keep at least one status reason.`,
          fieldPath: "rows",
        });
      }
    }
  }

  if (draft.operation === "update" && options?.baselineRows && options.baselineRows.length > 0) {
    const baseline = options.baselineRows;
    const rowIndex = new Map(draft.rows.map((row, index) => [row.rowId, index]));
    // "Inactive (2)": how an option is named in these messages
    const nameOf = (row: OptionDraftRow): string => `"${defaultLabelOf(row, draft.defaultLanguageCode)}" (${row.optionValue})`;
    // An option deleted in the grid still exists in Dataverse until the save runs, so its value isn't free yet
    const deletedInGrid = (loaded: OptionDraftRow): boolean => !rowIndex.has(loaded.rowId);
    const stateName = (value: number): string => draft.relatedOptions?.find((state) => state.value === value)?.label ?? String(value);
    const statusChanges = isStatusColumn(draft) ? findStatusChanges(draft.rows, baseline) : [];
    // A new status reason that reuses a deleted reason's value under another Status gets one message, below
    const reportedAsStatus = new Set(statusChanges.filter((change) => change.reusesValue).map((change) => change.rowId));

    for (const conflict of findValueOwnerConflicts(draft.rows, baseline)) {
      if (reportedAsStatus.has(conflict.rowId)) continue;
      const index = rowIndex.get(conflict.rowId) ?? 0;
      issues.push({
        code: "VALUE_BELONGS_TO_OTHER_OPTION",
        severity: "error",
        message: deletedInGrid(conflict.owner)
          ? `${nameOf(conflict.owner)} is still in use until its delete is saved. Use another value, or save the delete first and then change this one.`
          : `${nameOf(conflict.owner)} is already in use, so saving would overwrite it. Use an unused value, or drag rows to change their order.`,
        rowId: conflict.rowId,
        fieldPath: `rows.${index}.optionValue`,
      });
    }

    for (const change of statusChanges) {
      const ownerRow = draft.rows[rowIndex.get(change.loaded.rowId) ?? -1];
      // Both rows hold the value: the duplicate check already reports it
      if (change.reusesValue && ownerRow?.optionValue === change.loaded.optionValue) continue;
      const index = rowIndex.get(change.rowId) ?? 0;
      const from = stateName(change.from);
      const asReason = `${/^[aeiou]/i.test(from) ? "an" : "a"} ${from} status reason`;
      let message = `${nameOf(change.loaded)} is ${asReason} and can't be moved to ${stateName(change.to)}. Dataverse can't change the Status of an existing status reason.`;
      if (change.reusesValue) {
        message = deletedInGrid(change.loaded)
          ? `${nameOf(change.loaded)} is still in use as ${asReason} until its delete is saved. Use another value, or save the delete first and then add this one.`
          : `${nameOf(change.loaded)} is already in use as ${asReason}. Use an unused value.`;
      }
      issues.push({ code: "STATUS_CHANGE_NOT_SUPPORTED", severity: "error", message, rowId: change.rowId, fieldPath: `rows.${index}.${change.reusesValue ? "optionValue" : "stateCode"}` });
    }
  }

  const usedValues = new Set<number>();
  const usedExternalKeys = new Set<string>();

  draft.rows.forEach((row, index) => {
    const rowId = row.rowId;

    if (isStatusColumn(draft) && row.stateCode === undefined) {
      issues.push({
        code: "MISSING_STATE_CODE",
        severity: "error",
        message: "Choose the Status this status reason belongs to.",
        rowId,
        fieldPath: `rows.${index}.stateCode`,
      });
    }

    if (row.optionValue !== undefined) {
      if (!isOptionValue(row.optionValue)) {
        issues.push({
          code: "INVALID_OPTION_VALUE",
          severity: "error",
          message: `Option value must be an integer between ${MIN_OPTION_VALUE} and ${MAX_OPTION_VALUE}.`,
          rowId,
          fieldPath: `rows.${index}.optionValue`,
        });
      } else if (usedValues.has(row.optionValue)) {
        issues.push({
          code: "DUPLICATE_OPTION_VALUE",
          severity: "error",
          message: `Duplicate option value detected: ${row.optionValue}.`,
          rowId,
          fieldPath: `rows.${index}.optionValue`,
        });
      } else {
        usedValues.add(row.optionValue);
      }
    }

    if (row.externalKey) {
      const normalizedKey = row.externalKey.trim().toUpperCase();
      if (usedExternalKeys.has(normalizedKey)) {
        issues.push({
          code: "DUPLICATE_EXTERNAL_KEY",
          severity: "error",
          message: `Duplicate external key detected: ${row.externalKey}.`,
          rowId,
          fieldPath: `rows.${index}.externalKey`,
        });
      } else {
        usedExternalKeys.add(normalizedKey);
      }
    }

    if (!row.labels.length) {
      issues.push({
        code: "MISSING_LABELS",
        severity: "error",
        message: "Each row must include at least one localized label.",
        rowId,
        fieldPath: `rows.${index}.labels`,
      });
      return;
    }

    if (
      !hasLabelForLanguage(
        row,
        draft.defaultLanguageCode || DEFAULT_LANGUAGE_CODE,
      )
    ) {
      issues.push({
        code: "MISSING_DEFAULT_LANGUAGE_LABEL",
        severity: "error",
        message: `Missing label for default language code ${draft.defaultLanguageCode}.`,
        rowId,
        fieldPath: `rows.${index}.labels`,
      });
    }

    const languageSet = new Set<number>();
    row.labels.forEach((label, labelIndex) => {
      if (validateBlanks && !label.label.trim()) {
        issues.push({
          code: "EMPTY_LABEL",
          severity: "error",
          message: "Label text cannot be empty.",
          rowId,
          fieldPath: `rows.${index}.labels.${labelIndex}.label`,
        });
      } else if (label.label.length > MAX_LABEL_LENGTH) {
        issues.push({
          code: "LABEL_TOO_LONG",
          severity: "error",
          message: `Label must be ${MAX_LABEL_LENGTH} characters or fewer (currently ${label.label.length}).`,
          rowId,
          fieldPath: `rows.${index}.labels.${labelIndex}.label`,
        });
      }

      if (label.description && label.description.length > MAX_DESCRIPTION_LENGTH) {
        issues.push({
          code: "DESCRIPTION_TOO_LONG",
          severity: "warning",
          message: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer (currently ${label.description.length}).`,
          rowId,
          fieldPath: `rows.${index}.labels.${labelIndex}.description`,
        });
      }

      if (!isPositiveInteger(label.languageCode)) {
        issues.push({
          code: "INVALID_LANGUAGE_CODE",
          severity: "error",
          message: "Language code must be a positive integer LCID.",
          rowId,
          fieldPath: `rows.${index}.labels.${labelIndex}.languageCode`,
        });
      }

      if (languageSet.has(label.languageCode)) {
        issues.push({
          code: "DUPLICATE_LANGUAGE_LABEL",
          severity: "error",
          message: `Duplicate language entry ${label.languageCode} within one row.`,
          rowId,
          fieldPath: `rows.${index}.labels.${labelIndex}.languageCode`,
        });
      } else {
        languageSet.add(label.languageCode);
      }

      if (
        availableLanguageCodes &&
        availableLanguageCodes.length > 0 &&
        isPositiveInteger(label.languageCode) &&
        !availableLanguageCodes.includes(label.languageCode)
      ) {
        issues.push({
          code: "LABEL_LANGUAGE_NOT_INSTALLED",
          severity: "warning",
          message: `Language ${label.languageCode} is not installed in this environment and will be ignored by Dataverse.`,
          rowId,
          fieldPath: `labels.${labelIndex}.languageCode`,
        });
      }
    });
  });

  return issues;
}

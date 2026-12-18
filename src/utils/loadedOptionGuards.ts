import type { OptionDraftRow } from "../models/optionSetModels";

/** A grid row that holds the value of a different option in Dataverse. */
export interface ValueOwnerConflict {
    rowId: string;
    optionValue: number;
    /** The loaded option that has this value in Dataverse */
    owner: OptionDraftRow;
}

/**
 * The save and the review match grid rows to Dataverse options by value. A row that takes the value of another
 * loaded option (two values swapped, or a value whose row was renumbered or deleted) would edit that other option:
 * the label lands on it, and it keeps its own Status, color and the records that use it.
 * A new row may reuse the value of an option whose row was deleted from the grid; that only replaces its text.
 */
export function findValueOwnerConflicts(rows: readonly OptionDraftRow[], baseline: readonly OptionDraftRow[]): ValueOwnerConflict[] {
    const ownerByValue = new Map<number, OptionDraftRow>();
    for (const loaded of baseline) {
        if (loaded.optionValue !== undefined) ownerByValue.set(loaded.optionValue, loaded);
    }
    const loadedRowIds = new Set(baseline.map((loaded) => loaded.rowId));
    const gridRowsById = new Map(rows.map((row) => [row.rowId, row]));

    const conflicts: ValueOwnerConflict[] = [];
    for (const row of rows) {
        if (row.optionValue === undefined) continue;
        const owner = ownerByValue.get(row.optionValue);
        if (!owner || owner.rowId === row.rowId) continue;
        const ownerRow = gridRowsById.get(owner.rowId);
        // Both rows still hold the value: that's a duplicate, which validation reports on its own
        if (ownerRow?.optionValue === row.optionValue) continue;
        if (loadedRowIds.has(row.rowId) || ownerRow) conflicts.push({ rowId: row.rowId, optionValue: row.optionValue, owner });
    }
    return conflicts;
}

/** A status reason whose Status differs from the one it has in Dataverse. */
export interface StatusChange {
    rowId: string;
    from: number;
    to: number;
    /** The option as loaded from Dataverse */
    loaded: OptionDraftRow;
    /** True when the row isn't that option itself but reuses its value (a new row, or an import) */
    reusesValue: boolean;
}

/**
 * Status reasons whose Status was changed after loading. Dataverse has no action that moves an existing status
 * reason to another Status: UpdateOptionValue takes no State, so the save would keep the old one without saying so.
 * A row is compared with the option it was loaded as, or with the option whose value it reuses.
 */
export function findStatusChanges(rows: readonly OptionDraftRow[], baseline: readonly OptionDraftRow[]): StatusChange[] {
    const loadedById = new Map(baseline.map((loaded) => [loaded.rowId, loaded]));
    const loadedByValue = new Map<number, OptionDraftRow>();
    for (const loaded of baseline) {
        if (loaded.optionValue !== undefined) loadedByValue.set(loaded.optionValue, loaded);
    }

    const changes: StatusChange[] = [];
    for (const row of rows) {
        const own = loadedById.get(row.rowId);
        const loaded = own ?? (row.optionValue !== undefined ? loadedByValue.get(row.optionValue) : undefined);
        if (!loaded || loaded.stateCode === undefined || row.stateCode === undefined) continue;
        if (loaded.stateCode !== row.stateCode) changes.push({ rowId: row.rowId, from: loaded.stateCode, to: row.stateCode, loaded, reusesValue: !own });
    }
    return changes;
}

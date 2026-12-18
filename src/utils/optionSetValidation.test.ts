import { describe, expect, it } from "vitest";
import type { OptionDraftRow, OptionSetDraft } from "../models/optionSetModels";
import { validateOptionSetDraft } from "./optionSetValidation";

const EN = 1033;

function row(rowId: string, optionValue: number | undefined, extra: Partial<OptionDraftRow> = {}): OptionDraftRow {
    return { rowId, optionValue, labels: [{ languageCode: EN, label: `Option ${rowId}` }], ...extra };
}

function draft(overrides: Partial<OptionSetDraft>): OptionSetDraft {
    return {
        scope: "global",
        operation: "create",
        optionSetSchemaName: "new_tier",
        displayName: "Tier",
        description: "",
        solutionUniqueName: "",
        publisherPrefix: "new",
        optionValuePrefix: 10000,
        defaultLanguageCode: EN,
        entityLogicalName: "",
        attributeLogicalName: "",
        rows: [row("a", 100000000)],
        ...overrides,
    };
}

const local = { scope: "local", operation: "update", entityLogicalName: "account", optionSetSchemaName: "col" } as const;
const codes = (issues: ReturnType<typeof validateOptionSetDraft>, severity: "error" | "warning"): string[] => issues.filter((issue) => issue.severity === severity).map((issue) => issue.code);

describe("validateOptionSetDraft: solution", () => {
    it("only warns when a new global option set has no solution", () => {
        const issues = validateOptionSetDraft(draft({}));
        expect(codes(issues, "error")).toEqual([]);
        expect(issues.find((issue) => issue.code === "MISSING_SOLUTION")).toMatchObject({ severity: "warning", message: expect.stringContaining("Default Solution") });
    });

    it("says nothing about solutions for a Status column, whose action takes none", () => {
        const issues = validateOptionSetDraft(draft({ ...local, attributeLogicalName: "statecode", attributeType: "State" }));
        expect(issues.map((issue) => issue.code)).not.toContain("MISSING_SOLUTION");
    });
});

describe("validateOptionSetDraft: Status (statecode) column", () => {
    const stateDraft = (rows: OptionDraftRow[]): OptionSetDraft => draft({ ...local, attributeLogicalName: "statecode", attributeType: "State", rows });
    const loadedOptionValues = new Set([0, 1]);

    it("accepts relabelled rows", () => {
        expect(codes(validateOptionSetDraft(stateDraft([row("a", 0), row("b", 1)]), undefined, { loadedOptionValues }), "error")).toEqual([]);
    });

    it.each([
        ["added", [row("a", 0), row("b", 1), row("c", 2)]],
        ["removed", [row("a", 0)]],
        ["reordered", [row("b", 1), row("a", 0)]],
        ["renumbered", [row("a", 0), row("b", 5)]],
    ])("rejects %s values", (_, rows) => {
        expect(codes(validateOptionSetDraft(stateDraft(rows), undefined, { loadedOptionValues }), "error")).toContain("STATE_VALUES_FIXED");
    });
});

describe("validateOptionSetDraft: Status Reason column", () => {
    const relatedOptions = [
        { value: 0, label: "Active" },
        { value: 1, label: "Inactive" },
    ];
    const statusDraft = (rows: OptionDraftRow[]): OptionSetDraft => draft({ ...local, attributeLogicalName: "statuscode", attributeType: "Status", relatedOptions, rows });

    it("needs a Status on every reason", () => {
        const issues = validateOptionSetDraft(statusDraft([row("a", 1, { stateCode: 0 }), row("b", 2, { stateCode: 1 }), row("c", undefined)]));
        expect(issues.find((issue) => issue.code === "MISSING_STATE_CODE")).toMatchObject({ rowId: "c", severity: "error" });
    });

    it("needs at least one reason left in every Status", () => {
        const issues = validateOptionSetDraft(statusDraft([row("a", 1, { stateCode: 0 })]));
        expect(issues.find((issue) => issue.code === "STATE_WITHOUT_REASON")?.message).toContain("Inactive");
    });
});

describe("validateOptionSetDraft: edits that would land on another loaded option", () => {
    const relatedOptions = [
        { value: 0, label: "Active" },
        { value: 1, label: "Inactive" },
    ];
    const a = row("a", 100, { stateCode: 0 });
    const b = row("b", 101, { stateCode: 1 });
    const loadedStatus = (rows: OptionDraftRow[]): OptionSetDraft => draft({ ...local, attributeLogicalName: "statuscode", attributeType: "Status", relatedOptions, rows });
    const check = (rows: OptionDraftRow[]) => validateOptionSetDraft(loadedStatus(rows), undefined, { baselineRows: [a, b] });

    it("stops two loaded options from swapping values", () => {
        const issues = check([{ ...a, optionValue: 101 }, { ...b, optionValue: 100 }]);
        const taken = issues.filter((issue) => issue.code === "VALUE_BELONGS_TO_OTHER_OPTION");
        expect(taken.map((issue) => issue.rowId).sort()).toEqual(["a", "b"]);
        expect(taken[0]).toMatchObject({ severity: "error", fieldPath: expect.stringMatching(/optionValue$/) });
    });

    it("stops a loaded option from taking the value of a deleted one", () => {
        const issues = check([{ ...b, optionValue: 100 }]);
        expect(issues.find((issue) => issue.code === "VALUE_BELONGS_TO_OTHER_OPTION")).toMatchObject({
            rowId: "b",
            message: '"Option a" (100) is still in use until its delete is saved. Use another value, or save the delete first and then change this one.',
        });
    });

    it("lets a new row reuse the value of a deleted option when its Status matches", () => {
        const issues = check([b, row("new", 100, { stateCode: 0 })]);
        expect(codes(issues, "error")).toEqual([]);
    });

    it("refuses a new row that reuses a deleted option's value under another Status", () => {
        const issues = check([b, row("new", 100, { stateCode: 1 })]);
        // One message for the row, not a second "value in use" one
        expect(issues.filter((issue) => issue.rowId === "new")).toEqual([
            expect.objectContaining({
                code: "STATUS_CHANGE_NOT_SUPPORTED",
                rowId: "new",
                message: '"Option a" (100) is still in use as an Active status reason until its delete is saved. Use another value, or save the delete first and then add this one.',
            }),
        ]);
    });

    it("names a swapped option as already in use", () => {
        const issues = check([{ ...a, optionValue: 101 }, { ...b, optionValue: 100 }]);
        expect(issues.find((issue) => issue.rowId === "a")?.message).toBe('"Option b" (101) is already in use, so saving would overwrite it. Use an unused value, or drag rows to change their order.');
    });

    it("refuses a Status change on an existing reason, renumbered or not", () => {
        expect(check([{ ...a, stateCode: 1 }, b]).find((issue) => issue.code === "STATUS_CHANGE_NOT_SUPPORTED")).toMatchObject({ rowId: "a", message: '"Option a" (100) is an Active status reason and can\'t be moved to Inactive. Dataverse can\'t change the Status of an existing status reason.' });
        expect(check([{ ...a, optionValue: 105, stateCode: 1 }, b]).find((issue) => issue.code === "STATUS_CHANGE_NOT_SUPPORTED")?.rowId).toBe("a");
    });

    it("leaves duplicates to the duplicate check and allows a plain renumber to an unused value", () => {
        expect(codes(check([a, { ...row("new", 100), stateCode: 0 }, b]), "error")).toEqual(["DUPLICATE_OPTION_VALUE"]);
        expect(codes(check([{ ...a, optionValue: 105 }, b]), "error")).toEqual([]);
    });
});

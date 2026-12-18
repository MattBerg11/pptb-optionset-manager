import { Button, Dropdown, Input, Option, Tooltip, mergeClasses } from "@fluentui/react-components";
import { ChevronDownRegular, ChevronRightRegular, DeleteRegular, ReOrderDotsVerticalRegular } from "@fluentui/react-icons";
import { memo, useRef } from "react";
import { MAX_OPTION_VALUE, MIN_OPTION_VALUE } from "../../../constants";
import type { OptionDraftRow, RelatedOption } from "../../../models/optionSetModels";
import { OptionMetadataPopover } from "./OptionMetadataPopover";

interface OptionRowMainProps {
    row: OptionDraftRow;
    rowIndex: number;
    rowCount: number;
    defaultLanguageCode: number;
    styles: Record<string, string>;
    isExpanded: boolean;
    singleLanguageMode?: boolean;
    isError: boolean;
    isApiSuccess: boolean;
    isDragOver: boolean;
    draggingIndex: number | null;
    onUpdateRow: (rowId: string, updater: (row: OptionDraftRow) => OptionDraftRow) => void;
    onRemoveRow: (rowId: string) => void;
    toggleRowExpansion: (rowId: string) => void;
    setDraggingIndex: (value: number | null) => void;
    setDragOverIndex: (value: number | null) => void;
    onReorderRows: (fromIndex: number, toIndex: number) => void;
    hideAdvancedProperties?: boolean;
    isDirty?: boolean;
    reorderingEnabled?: boolean;
    /** Value that will be assigned on save when the row has none; shown as the placeholder */
    autoValue?: number;
    statusKind?: "state" | "status";
    relatedOptions?: readonly RelatedOption[];
    isNewRow?: boolean;
    readOnly?: boolean;
}

export const OptionRowMain = memo(function OptionRowMain({
    row,
    rowIndex,
    rowCount,
    defaultLanguageCode,
    styles,
    isExpanded,
    singleLanguageMode,
    isError,
    isApiSuccess,
    isDragOver,
    draggingIndex,
    onUpdateRow,
    onRemoveRow,
    toggleRowExpansion,
    setDraggingIndex,
    setDragOverIndex,
    onReorderRows,
    hideAdvancedProperties,
    isDirty,
    reorderingEnabled,
    autoValue,
    statusKind,
    relatedOptions = [],
    isNewRow,
    readOnly,
}: OptionRowMainProps): JSX.Element {
    const defaultLabel = row.labels.find((entry) => entry.languageCode === defaultLanguageCode) ?? row.labels[0];
    const colorInputRef = useRef<HTMLInputElement>(null);
    const fixedOption = statusKind === "state";
    const showDelete = rowCount > 1 && !fixedOption && !readOnly;
    // UpdateStateValue takes no external value or hidden flag. A status reason can be hidden (UpdateOptionValue
    // takes IsHidden), but its external value is left alone.
    const showMetadata = !hideAdvancedProperties && !fixedOption && !readOnly;
    const relatedChoices = fixedOption ? relatedOptions.filter((option) => option.stateCode === row.optionValue) : relatedOptions;
    const relatedValue = fixedOption ? row.defaultStatusCode : row.stateCode;
    const relatedText = relatedOptions.find((option) => option.value === relatedValue)?.label ?? relatedValue?.toString() ?? "";

    return (
        <tr
            id={`row-${row.rowId}`}
            className={mergeClasses(isDirty ? styles.rowDirty : "", isError ? styles.rowError : "", isApiSuccess ? styles.rowSuccess : "", isDragOver ? styles.dragOverRow : "")}
            tabIndex={0}
            draggable={reorderingEnabled === true}
            aria-label={`Option row: ${defaultLabel?.label || "Unnamed"}, value ${row.optionValue ?? "not set"}`}
            onKeyDown={(event) => {
                if (!reorderingEnabled) return;
                if (event.altKey && event.key === "ArrowUp" && rowIndex > 0) {
                    event.preventDefault();
                    onReorderRows(rowIndex, rowIndex - 1);
                }
                if (event.altKey && event.key === "ArrowDown" && rowIndex < rowCount - 1) {
                    event.preventDefault();
                    onReorderRows(rowIndex, rowIndex + 1);
                }
            }}
            onDragStart={(event) => {
                if (!reorderingEnabled) return;
                setDraggingIndex(rowIndex);
                event.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(event) => {
                event.preventDefault();
                setDragOverIndex(rowIndex);
            }}
            onDrop={(event) => {
                event.preventDefault();
                if (draggingIndex !== null && draggingIndex !== rowIndex) {
                    onReorderRows(draggingIndex, rowIndex);
                }
                setDraggingIndex(null);
                setDragOverIndex(null);
            }}
            onDragEnd={() => {
                setDraggingIndex(null);
                setDragOverIndex(null);
            }}
        >
            {/* Reorder handle cell */}
            {reorderingEnabled && (
                <td className={mergeClasses(styles.td, styles.dragCell)}>
                    <Tooltip content={"Drag to reorder \u00b7 Alt+\u2191/\u2193 to move with keyboard"} relationship="description">
                        <button className={styles.dragHandle} aria-roledescription="reorder handle" aria-label={`Reorder "${defaultLabel?.label || "option"}"; drag or use Alt+Up/Down`}>
                            <ReOrderDotsVerticalRegular />
                        </button>
                    </Tooltip>
                </td>
            )}
            {/* Chevron cell, omitted entirely when no other languages are installed */}
            {!singleLanguageMode && (
                <td className={mergeClasses(styles.td, styles.chevronCell)}>
                    <Button
                        appearance="subtle"
                        size="small"
                        icon={isExpanded ? <ChevronDownRegular /> : <ChevronRightRegular />}
                        className={styles.chevronBtn}
                        onClick={() => toggleRowExpansion(row.rowId)}
                        aria-label={isExpanded ? "Collapse language options" : "Expand language options"}
                        aria-expanded={isExpanded}
                    />
                </td>
            )}
            {/* Color cell */}
            <td className={mergeClasses(styles.td, styles.colorCell)}>
                {!fixedOption && (
                    <>
                        <button
                            className={styles.colorSwatch}
                            style={{ backgroundColor: row.color ?? undefined }}
                            onClick={() => colorInputRef.current?.click()}
                            title={readOnly ? (row.color ?? "No color") : row.color ? `Row color: ${row.color}. Click to change` : "Set row color"}
                            aria-label={readOnly ? `Row color: ${row.color ?? "none"}` : row.color ? `Row color: ${row.color}. Click to change` : "Set row color"}
                            type="button"
                            disabled={readOnly}
                        />
                        <input
                            ref={colorInputRef}
                            type="color"
                            value={row.color ?? ""}
                            onChange={(event) => {
                                const color = (event.target as HTMLInputElement).value;
                                onUpdateRow(row.rowId, (current) => ({ ...current, color }));
                            }}
                            className={styles.colorInput}
                            aria-hidden="true"
                            tabIndex={-1}
                        />
                    </>
                )}
            </td>
            {/* label cell */}
            <td className={mergeClasses(styles.td, styles.labelColumn)}>
                <Input
                    type="text"
                    size="small"
                    value={defaultLabel?.label ?? ""}
                    className={styles.inputFlex}
                    style={{ width: "100%" }}
                    aria-label="Label"
                    readOnly={readOnly}
                    onChange={(event) => {
                        onUpdateRow(row.rowId, (current) => {
                            const labels = [...current.labels];
                            const targetIndex = labels.findIndex((entry) => entry.languageCode === defaultLanguageCode);
                            if (targetIndex >= 0) {
                                labels[targetIndex] = {
                                    ...labels[targetIndex],
                                    label: (event.target as HTMLInputElement).value,
                                };
                            } else {
                                labels.push({
                                    languageCode: defaultLanguageCode,
                                    label: (event.target as HTMLInputElement).value,
                                    description: "",
                                });
                            }
                            return {
                                ...current,
                                labels,
                            };
                        });
                    }}
                />
            </td>
            {/* value column */}
            <td className={mergeClasses(styles.td, styles.valueColumn)}>
                <Input
                    type="number"
                    size="small"
                    min={MIN_OPTION_VALUE}
                    max={MAX_OPTION_VALUE}
                    step={0}
                    value={row.optionValue?.toString() ?? ""}
                    placeholder={autoValue !== undefined ? String(autoValue) : "Auto"}
                    className={mergeClasses(styles.inputFlex, styles.numberInput)}
                    style={{ width: "100%" }}
                    aria-label="Numeric value"
                    readOnly={fixedOption || readOnly}
                    onChange={(event) => {
                        const value = (event.target as HTMLInputElement).value;
                        const parsed = value ? Number(value) : undefined;
                        onUpdateRow(row.rowId, (current) => ({
                            ...current,
                            optionValue: parsed,
                        }));
                    }}
                />
            </td>
            {/* Status of a status reason, or default status reason of a Status */}
            {statusKind && (
                <td className={styles.td}>
                    <Dropdown
                        size="small"
                        className={styles.relatedDropdown}
                        aria-label={fixedOption ? "Default status reason" : "Status"}
                        placeholder={fixedOption ? "Default status reason" : "Status"}
                        value={relatedText}
                        selectedOptions={relatedValue !== undefined ? [String(relatedValue)] : []}
                        disabled={!fixedOption && !isNewRow}
                        onOptionSelect={(_, data) => {
                            const selected = Number(data.optionValue);
                            onUpdateRow(row.rowId, (current) => (fixedOption ? { ...current, defaultStatusCode: selected } : { ...current, stateCode: selected }));
                        }}
                    >
                        {relatedChoices.map((option) => (
                            <Option key={option.value} value={String(option.value)} text={option.label}>
                                {option.label}
                            </Option>
                        ))}
                    </Dropdown>
                </td>
            )}
            {/* description column */}
            <td className={mergeClasses(styles.td, styles.descriptionColumn)}>
                <Input
                    type="text"
                    size="small"
                    value={defaultLabel?.description ?? ""}
                    className={styles.inputFlex}
                    style={{ width: "100%" }}
                    aria-label="Description"
                    readOnly={readOnly}
                    onChange={(event) => {
                        onUpdateRow(row.rowId, (current) => {
                            const labels = [...current.labels];
                            const targetIndex = labels.findIndex((entry) => entry.languageCode === defaultLanguageCode);
                            if (targetIndex >= 0) {
                                labels[targetIndex] = {
                                    ...labels[targetIndex],
                                    description: (event.target as HTMLInputElement).value,
                                };
                            } else {
                                labels.push({
                                    languageCode: defaultLanguageCode,
                                    label: "",
                                    description: (event.target as HTMLInputElement).value,
                                });
                            }
                            return {
                                ...current,
                                labels,
                            };
                        });
                    }}
                />
            </td>
            <td className={mergeClasses(styles.td, showDelete ? styles.actionCell : styles.actionCellSingle)}>
                <div className={styles.actionButtons}>
                    {showMetadata && (
                        <OptionMetadataPopover
                            styles={styles}
                            externalKey={row.externalKey}
                            hidden={row.hidden}
                            showExternalValue={!statusKind}
                            onExternalKeyChange={(value) => onUpdateRow(row.rowId, (current) => ({ ...current, externalKey: value }))}
                            onHiddenChange={(value) => onUpdateRow(row.rowId, (current) => ({ ...current, hidden: value }))}
                        />
                    )}
                    {showDelete && <Button appearance="subtle" size="small" icon={<DeleteRegular />} onClick={() => onRemoveRow(row.rowId)} title="Remove row" aria-label="Remove row" />}
                </div>
            </td>
        </tr>
    );
});

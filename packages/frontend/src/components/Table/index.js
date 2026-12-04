import { AMOUNTS, FINANCIAL, INVENTORY, PERSONAL } from '@dmmarket/permissions/information';
import PrintConfigModal from 'components/Modals/PrintConfigModal';
import debounce from 'lodash.debounce';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { actions, useRowSelect, useSortBy, useTable } from 'react-table';
import './styles.css';

/**
 * Shared Table component with opt‑in server‑side features.
 *
 * @param {object} props
 *
 * @param {Array}          [props.data=[]]                            - Row data array.
 * @param {boolean}        [props.loading]                            - Show spinner overlay.
 * @param {Array}          [props.columns=[]]                         - Column definitions.
 * @param {string}         [props.emptyMessage='Sin datos']           - Empty‑state message.
 * @param {string}         [props.className]                          - CSS class on `<table>`.
 * @param {number|null}    [props.maxHeight=350]                      - Scroll max‑height (`null` disables).
 *
 * @param {string}         [props.filterPlaceholder]                  - Client‑side filter placeholder.
 * @param {Function}       [props.onFilter]                           - Client‑side filter callback `(term)`.
 *
 * @param {boolean}        [props.showFooter=false]                   - Show footer row.
 * @param {Object<string, (string|number)>} [props.summaries]         - Pre‑computed summary values keyed by column `accessor`.
 *
 * @param {Function}       [props.onRowSelect]                        - Row‑select callback `(rowData)`. Enables clickable rows; with `multiSelect` enables checkbox multi‑select (callback receives the array of selected rows — all pages when `preserveSelection` is on).
 * @param {boolean}        [props.multiSelect=false]                  - Enable checkbox column + multi‑select mode (requires `onRowSelect`). Supports Ctrl / Shift.
 * @param {Function}       [props.onRowClick]                         - Row‑click callback `(rowData)`.
 *
 * @param {object}         [props.sorting]                            - Sorting config. Server‑side when `onSort` is provided; client‑side (react‑table) otherwise.
 * @param {boolean}         props.sorting.enabled
 * @param {Array<{id: string, desc: boolean}>} [props.sorting.sortBy] - Initial sort state.
 * @param {Function}        props.sorting.onSort                      - Callback `(sortBy)` on header click (server‑side).
 * @param {boolean}        [props.sorting.resetOnDataChange=true]     - Reset sort when `data` changes (react‑table default). Set `false` to keep the user's sort across data updates.
 *
 * @param {object}         [props.pagination]                         - Server‑side pagination config.
 * @param {boolean}         props.pagination.enabled
 * @param {number}          props.pagination.page                     - Current page (1‑based).
 * @param {number}          props.pagination.totalPages               - Total page count.
 * @param {Function}        props.pagination.onPageChange             - Callback `(page)` on page change.
 * @param {number}         [props.pagination.totalRows]               - Total row count across all pages (enables "Showing X‑Y of Z" label).
 * @param {number}         [props.pagination.pageSize]                - Rows per page (for "Showing X‑Y of Z"; defaults to data.length).
 *
 * @param {object}         [props.search]                             - Server‑side search config.
 * @param {boolean}         props.search.enabled
 * @param {string}         [props.search.placeholder='Buscar...']     - Search input placeholder.
 * @param {string}         [props.search.ariaLabel='Buscar...']        - Accessible search input name.
 * @param {Function}        props.search.onSearch                     - Debounced callback `(term)`.
 *
 * @param {object}         [props.print]                              - Print config.
 * @param {boolean}         props.print.enabled
 * @param {Function}       [props.print.onGlobalPrint]                - Global‑print callback. Runs after the config dialog; receives `{ columns, orientation, currency, sortBy, extra }` (columns = selected column definitions, currency = 'USD' | 'Bs', sortBy = `[{ id, desc }]` in priority order, empty = unsorted; extra = enabled toggles from `print.filters`).
 * @param {string}         [props.print.storageKey]                   - Unique id for this table. Persists the print config (columns/orientation/currency/sort/filters) in localStorage per table.
 * @param {string}         [props.print.defaultOrientation='portrait'] - Page orientation preselected in the config dialog.
 * @param {boolean}        [props.print.enabled]                  - Show the global print button (icon-only).
 * @param {boolean}        [props.print.perRowPrint=false]            - Show per‑row print button.
 * @param {Function}       [props.print.onRowPrint]                   - Per‑row print callback `(rowData)`.
 * @param {Array<{key: string, label: string}>} [props.print.filters] - Extra boolean toggles shown in the print config dialog (e.g. `[{ key: 'stockOnly', label: 'Solo productos con stock > 0' }]`). State lands in the config passed to `onGlobalPrint` as `extra[key]`.
 */
/**
 * Build a page-number array with ellipsis for large page counts.
 * Examples for totalPages=20:
 *   current=1  => [1, 2, 3, 4, 5, '...', 20]
 *   current=6  => [1, '...', 5, 6, 7, '...', 20]
 *   current=18 => [1, '...', 17, 18, 19, '...', 20]
 */
const getPageNumbers = (current, totalPages, windowSize = 3) => {
    if (totalPages <= windowSize + 4) {
        // Small set — show all
        const pages = [];
        for (let i = 1; i <= totalPages; i++) pages.push(i);
        return pages;
    }

    const pages = [];
    const leftBound = Math.max(2, current - Math.floor((windowSize - 1) / 2));
    const rightBound = Math.min(totalPages - 1, leftBound + windowSize - 1);

    // Always include first page
    pages.push(1);

    // Left ellipsis?
    if (leftBound > 2) pages.push('ellipsis-before');
    else if (leftBound === 2) pages.push(2);

    // Middle window
    for (let i = Math.max(leftBound, 3); i <= rightBound; i++) {
        pages.push(i);
    }

    // Right ellipsis?
    if (rightBound < totalPages - 1) pages.push('ellipsis-after');
    else if (rightBound === totalPages - 1) pages.push(totalPages - 1);

    // Always include last page
    pages.push(totalPages);

    return pages;
};

// Acción de reducer propio para deseleccionar por id SIN depender de rowsById
// (react-table solo puede togglear filas de la página actual; un id de otra
// página crashea el reducer de useRowSelect con `rowsById[id].isGrouped`).
const REMOVE_SELECTED_ROWS = 'removeSelectedRows';

const useRemoveSelectedRows = (hooks) => {
    hooks.stateReducers.push((state, action) => {
        if (action.type !== REMOVE_SELECTED_ROWS) return state;
        const selectedRowIds = { ...(state.selectedRowIds || {}) };
        action.ids.forEach((id) => {
            delete selectedRowIds[id];
        });
        return { ...state, selectedRowIds };
    });
};

const Table = ({
    // ── core ──
    data = [],
    loading,
    columns: inputColumns = [],
    emptyMessage = 'Sin datos',
    /** Texto secundario bajo `emptyMessage` cuando la tabla está vacía. */
    emptySubtitle = 'No hay registros para mostrar.',
    className,
    maxHeight = 350,

    // ── filter ──
    filterPlaceholder,
    onFilter,

    // ── footer / summaries ──
    showFooter = false,
    /** { columnAccessor: value } — auto‑rendered in the footer row */
    summaries,

    // ── row modes ──
    onRowSelect,
    multiSelect = false,
    onRowClick,

    // ── server‑side sorting ──
    sorting,

    // ── server‑side pagination ──
    pagination,

    // ── server‑side search ──
    search,

    // ── print ──
    print,

    // ── selection reset ──
    /** Changing this value clears all selected rows */
    clearSelectionSignal,
    /** `{ key, ids }` — when `key` changes, deselects the given row ids (works even for rows not on the current page). */
    deselectSignal,
    /** Stable row id accessor `(row) => id`. Required for selection to survive `data` changes (pagination, search, sort). */
    getRowId,
    /** Keep selection when `data` changes (react-table resets it by default). Enables cross-page multi-select. */
    preserveSelection = false,

    // ── controlled selection (parent owns the list) ──
    /** When provided, selection becomes fully controlled: the parent keeps the
        array of selected row originals, the Table only renders checkboxes and
        reports toggles via `onRowSelect`. Enables "select all" across pages. */
    selectedRows,
    /** Called when the user checks the header "select all" box (cross-page). */
    onSelectAll,
    /** Called when the user unchecks the header box with everything of the
        current filter selected — the parent removes ALL rows matching the
        current filter (every page), not just the visible page. */
    onDeselectAll,

    // ── layout ──
    /** Fill the parent's height (flex column): the table body stretches and scrolls internally. */
    fillHeight = false,
    scrollLabel,

    // ── sorted rows ──
    /** Called with the displayed rows' originals (`Array`) whenever the sorted/filtered data changes. */
    onSortedRowsChange,
}) => {
    const columns = useMemo(
        () =>
            inputColumns.filter((column) => {
                const field = column.accessor;
                const protectedField =
                    [AMOUNTS, FINANCIAL, PERSONAL, INVENTORY].some((group) => group.has(field)) || field === 'total';
                return (
                    !protectedField ||
                    data.some((row) => Object.hasOwn(row, field)) ||
                    Object.hasOwn(summaries || {}, field)
                );
            }),
        [inputColumns, data, summaries],
    );
    /* ── Plugins ── */
    const plugins = useMemo(() => {
        const list = [];
        if (sorting?.enabled) list.push(useSortBy);
        if (onRowSelect && multiSelect) {
            list.push(useRowSelect);
            list.push(useRemoveSelectedRows);
        }
        return list;
    }, [sorting?.enabled, multiSelect, !!onRowSelect]);

    /* ── Table options ── */
    const tableOptions = useMemo(() => {
        const opts = { columns, data };

        if (getRowId) opts.getRowId = getRowId;
        if (preserveSelection) opts.autoResetSelectedRows = false;

        if (sorting?.enabled) {
            opts.manualSortBy = !!sorting.onSort;
            opts.disableMultiSort = true;
            // Server-side sorting: clicks toggle asc <-> desc and never remove the sort
            // (react-table's default "third click removes" maps to no-op in server handlers).
            opts.disableSortRemove = true;
            if (sorting.resetOnDataChange === false) opts.autoResetSortBy = false;
            if (sorting.sortBy?.length) {
                opts.initialState = { sortBy: sorting.sortBy };
            }
        }

        return opts;
        // sorting.sortBy intentionally omitted — initial value only.
    }, [sorting?.enabled, sorting?.resetOnDataChange, columns, data, getRowId, preserveSelection]);

    const { getTableProps, getTableBodyProps, headerGroups, footerGroups, rows, prepareRow, state, dispatch } =
        useTable(tableOptions, ...plugins);

    /* ── Controlled selection (parent owns the list) ── */
    const isControlled = Array.isArray(selectedRows);
    const idOf = useMemo(() => (getRowId ? (row) => getRowId(row) : (row) => row.id), [getRowId]);
    const selectedIdSet = useMemo(
        () => (isControlled ? new Set(selectedRows.map(idOf)) : null),
        [isControlled, selectedRows, idOf],
    );
    const lastSelectedIndexRef = useRef(null);

    /* ── Sync selection state → parent callback ── */
    // Cache selected row objects by stable row id so the callback can report
    // selections accumulated across pages (see `preserveSelection`).
    const selectedRowsCacheRef = useRef({});
    const lastSelectionRef = useRef(null);

    useEffect(() => {
        if (onRowSelect && multiSelect && !isControlled) {
            const cache = selectedRowsCacheRef.current;
            rows.forEach((r) => {
                if (r.isSelected) cache[r.id] = r.original;
                else delete cache[r.id];
            });
            const allSelected = Object.keys(state.selectedRowIds)
                .map((id) => cache[id])
                .filter(Boolean);
            const prev = lastSelectionRef.current;
            const changed =
                prev === null || prev.length !== allSelected.length || prev.some((row, i) => row !== allSelected[i]);
            if (changed) {
                lastSelectionRef.current = allSelected;
                onRowSelect(allSelected);
            }
        }
    }, [state.selectedRowIds, isControlled]);

    /* ── Global selection clear (signal from parent) ── */
    useEffect(() => {
        if (clearSelectionSignal && dispatch && !isControlled) {
            dispatch({ type: actions.resetSelectedRows });
        }
    }, [clearSelectionSignal, dispatch, isControlled]);

    /* ── Targeted row deselection (e.g. removing one invoice from a selection modal) ── */
    useEffect(() => {
        if (deselectSignal?.ids?.length && dispatch && !isControlled) {
            // Los ids de otra página no existen en rowsById: react-table no puede
            // togglarlos (crashea). Se eliminan del cache de selección y con el
            // reducer propio; el efecto de sync notifica al padre con la lista nueva.
            deselectSignal.ids.forEach((id) => {
                delete selectedRowsCacheRef.current[id];
            });
            dispatch({ type: REMOVE_SELECTED_ROWS, ids: deselectSignal.ids });
        }
    }, [deselectSignal, dispatch, isControlled]);

    /* ── Notify sorted/filtered rows (for external consumers like PDF export) ── */
    useEffect(() => {
        if (onSortedRowsChange) {
            onSortedRowsChange(rows.map((r) => r.original));
        }
    }, [rows, onSortedRowsChange]);

    /* ── Server‑side sort notifier ── */
    const prevSortByRef = useRef(null);

    useEffect(() => {
        if (!sorting?.enabled || !sorting?.onSort) return;
        const curr = JSON.stringify(state.sortBy);
        const prev = JSON.stringify(prevSortByRef.current);
        if (curr !== prev) {
            prevSortByRef.current = state.sortBy;
            sorting.onSort(state.sortBy);
        }
    }, [state.sortBy, sorting?.enabled, sorting?.onSort]);

    /* ── Debounced filter ── */
    const onFilterDebounced = useCallback(
        debounce((value) => {
            if (onFilter) onFilter(value);
        }, 500),
        [onFilter],
    );

    /* ── Server‑side search ── */
    const [searchTerm, setSearchTerm] = useState(search?.initialValue || '');

    const onSearchDebounced = useCallback(
        debounce((value) => {
            if (search?.onSearch) search.onSearch(value);
        }, 500),
        [search?.onSearch],
    );

    useEffect(() => {
        return () => onSearchDebounced.cancel();
    }, [onSearchDebounced]);

    const handleSearchChange = useCallback(
        (e) => {
            const value = e.target.value;
            setSearchTerm(value);
            onSearchDebounced(value);
        },
        [onSearchDebounced],
    );

    /* ── Per‑row print helpers ── */
    const hasPerRowPrint = print?.enabled && print?.perRowPrint && print?.onRowPrint;
    const hasSelectCol = onRowSelect && multiSelect;
    const totalColSpan = columns.length + (hasPerRowPrint ? 1 : 0) + (hasSelectCol ? 1 : 0);

    /* ── Global print (config dialog runs first) ── */
    const [showPrintConfig, setShowPrintConfig] = useState(false);
    // Incrementa en cada apertura para REMONTAR el modal con estado fresco:
    // PrintConfigModal lee su config guardada en el inicializador de useState
    // (determinista, sin efectos).
    const [printOpenCount, setPrintOpenCount] = useState(0);

    const handlePrintButtonClick = useCallback(() => {
        setShowPrintConfig(true);
        setPrintOpenCount((c) => c + 1);
    }, []);

    const handlePrintConfirm = useCallback(
        (config) => {
            setShowPrintConfig(false);
            print?.onGlobalPrint?.({ ...config, search: searchTerm });
        },
        [print?.onGlobalPrint, searchTerm],
    );

    /* ── Select-all handler (uncontrolled mode: current page only) ── */
    const handleToggleAll = useCallback(() => {
        const allChecked = rows.length > 0 && rows.every((r) => r.isSelected);
        if (allChecked) {
            rows.forEach((r) => {
                if (r.isSelected) r.toggleRowSelected();
            });
        } else {
            rows.forEach((r) => {
                if (!r.isSelected) r.toggleRowSelected();
            });
        }
    }, [rows]);

    /* ── Row renderers ── */

    const SelectRow = ({ row, multiSelect: multi }) => {
        const isSel = isControlled ? selectedIdSet.has(row.id) : row.isSelected;

        const handleClick = (e) => {
            if (isControlled) {
                // Controlled: compute the new list from the parent's selection.
                if (e.shiftKey && !e.ctrlKey && multi && lastSelectedIndexRef.current != null) {
                    const last = lastSelectedIndexRef.current;
                    const [from, to] = last < row.index ? [last, row.index] : [row.index, last];
                    const rangeIds = new Set();
                    rows.slice(from, to + 1).forEach((r) => {
                        rangeIds.add(r.id);
                    });
                    const next = selectedRows.filter((o) => !rangeIds.has(idOf(o)));
                    rows.slice(from, to + 1).forEach((r) => {
                        if (r.index !== last && !selectedIdSet.has(r.id)) next.push(r.original);
                    });
                    onRowSelect(next);
                } else {
                    const next = selectedIdSet.has(row.id)
                        ? selectedRows.filter((o) => idOf(o) !== row.id)
                        : [...selectedRows, row.original];
                    onRowSelect(next);
                }
                lastSelectedIndexRef.current = row.index;
                return;
            }

            // Uncontrolled: internal react-table state.
            const lastIdx = Object.keys(state.selectedRowIds).pop();
            const newIdx = row.index;

            if (e.shiftKey && !e.ctrlKey && multi && lastIdx != null) {
                const last = Number(lastIdx);
                const [from, to] = last < newIdx ? [last, newIdx] : [newIdx, last];
                for (let i = from; i <= to; i++) {
                    if (i !== last) rows[i].toggleRowSelected();
                }
            } else {
                // Plain click (and ctrl/cmd-click) toggles this row without touching
                // any other selection — accumulated selection survives pagination,
                // search and filter changes.
                row.toggleRowSelected();
            }
        };

        return (
            <tr
                {...row.getRowProps({ onClick: handleClick })}
                className={isSel ? 'row-selected' : ''}
                style={{
                    background: isSel ? '#2d3748' : 'transparent',
                    color: isSel ? '#e4e6ea' : '#c4cad4',
                    cursor: 'pointer',
                }}
            >
                {hasSelectCol && (
                    // Sin stopPropagation: el click en la celda del checkbox
                    // burbujea al tr y togglea la fila (el input es readOnly +
                    // pointerEvents:none, así que el click aterriza en el td).
                    <td
                        style={{
                            width: 40,
                            textAlign: 'center',
                            background: isSel ? '#2d3748' : 'transparent',
                            cursor: 'pointer',
                        }}
                    >
                        <input
                            type="checkbox"
                            checked={isSel}
                            readOnly
                            style={{ cursor: 'pointer', pointerEvents: 'none' }}
                        />
                    </td>
                )}
                {row.cells.map((cell) => (
                    <td
                        key={cell.column.id}
                        title={cell.value}
                        {...cell.getCellProps()}
                        style={{
                            background: isSel ? '#2d3748' : 'transparent',
                            color: isSel ? '#e4e6ea' : '#c4cad4',
                        }}
                    >
                        {cell.render('Cell')}
                    </td>
                ))}
                {hasPerRowPrint && (
                    <RowActionCell
                        allowed={!print.canPrintRow || print.canPrintRow(row.original)}
                        onPrint={print.onRowPrint}
                        rowData={row.original}
                        isSelected={isSel}
                    />
                )}
            </tr>
        );
    };

    const ClickableRow = React.memo(({ row, onClick }) => {
        return (
            <tr onClick={() => onClick(row.original)} className="table-row-clickable" style={{ cursor: 'pointer' }}>
                {row.cells.map((cell) => (
                    <td key={cell.column.id} {...cell.getCellProps()}>
                        {cell.render('Cell')}
                    </td>
                ))}
                {hasPerRowPrint && (
                    <RowActionCell
                        allowed={!print.canPrintRow || print.canPrintRow(row.original)}
                        onPrint={print.onRowPrint}
                        rowData={row.original}
                    />
                )}
            </tr>
        );
    });

    const StaticRow = React.memo(({ row }) => {
        return (
            <tr>
                {row.cells.map((cell) => (
                    <td key={cell.column.id} {...cell.getCellProps()}>
                        {cell.render('Cell')}
                    </td>
                ))}
                {hasPerRowPrint && (
                    <RowActionCell
                        allowed={!print.canPrintRow || print.canPrintRow(row.original)}
                        onPrint={print.onRowPrint}
                        rowData={row.original}
                    />
                )}
            </tr>
        );
    });

    const renderRow = useCallback(
        (row) => {
            prepareRow(row);
            if (onRowSelect && multiSelect) return <SelectRow key={row.id} row={row} multiSelect={multiSelect} />;
            if (onRowSelect || onRowClick)
                return <ClickableRow key={row.id} row={row} onClick={onRowSelect || onRowClick} />;
            return <StaticRow key={row.id} row={row} />;
        },
        // SelectRow cierra sobre selectedRows/selectedIdSet: cuando la selección
        // cambia, hay que recrear el renderer o la fila muestra estado viejo.
        [onRowSelect, multiSelect, onRowClick, prepareRow, isControlled, selectedIdSet, selectedRows, idOf],
    );

    /* ── Loading spinner ── */
    const spinner = loading && (
        <div
            className="position-absolute top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center"
            style={{
                zIndex: 2,
                background: 'rgba(30, 33, 38, 0.6)',
                backdropFilter: 'blur(1px)',
            }}
        >
            <span
                className="spinner-border"
                role="status"
                aria-hidden="true"
                style={{ width: '2.5rem', height: '2.5rem', color: '#e4e6ea' }}
            />
        </div>
    );

    /* ── Sort chevron ── */
    const renderSortChevron = (column) => {
        if (!sorting?.enabled || !column.canSort) return null;
        const active = column.isSorted;

        return (
            <span className={`sort-chevron ${active ? 'active' : ''}`}>
                <span
                    style={{
                        color: active && !column.isSortedDesc ? 'var(--brand-accent)' : undefined,
                    }}
                >
                    <ChevronUp />
                </span>
                <span
                    style={{
                        color: active && column.isSortedDesc ? 'var(--brand-accent)' : undefined,
                    }}
                >
                    <ChevronDown />
                </span>
            </span>
        );
    };

    /* ── Table head ── */
    const thead = (() => {
        const visibleIds = new Set(rows.map((r) => r.id));
        // "Todo seleccionado" se define sobre las filas VISIBLES, no por comparar
        // cantidades: con selección acumulada de un select-all previo (otro
        // filtro) el length del padre supera al total del filtro actual aunque
        // las visibles ya no estén seleccionadas.
        const allVisibleSelected = isControlled && visibleIds.size > 0 && rows.every((r) => selectedIdSet.has(r.id));
        const someVisibleSelected =
            isControlled && visibleIds.size > 0 && rows.some((r) => selectedIdSet.has(r.id)) && !allVisibleSelected;

        const handleHeaderCheck = isControlled
            ? () => {
                  if (allVisibleSelected) {
                      // Uncheck: el padre quita TODAS las filas del filtro actual
                      // (todas las páginas), conservando la selección acumulada
                      // de otros filtros. Fallback sin onDeselectAll: solo las
                      // filas de la página visible.
                      if (onDeselectAll) onDeselectAll();
                      else onRowSelect(selectedRows.filter((o) => !visibleIds.has(idOf(o))));
                  } else if (onSelectAll) {
                      // Select ALL across pages (parent fetches the full dataset)
                      onSelectAll();
                  } else {
                      handleToggleAll();
                  }
              }
            : handleToggleAll;

        let allChecked;
        let someChecked;
        if (isControlled) {
            allChecked = allVisibleSelected;
            someChecked = someVisibleSelected;
        } else {
            allChecked = rows.length > 0 && rows.every((r) => r.isSelected);
            someChecked = rows.some((r) => r.isSelected) && !allChecked;
        }

        return (
            <thead>
                {headerGroups.map((hg) => (
                    <tr {...hg.getHeaderGroupProps()} key={hg.getHeaderGroupProps().key}>
                        {hasSelectCol && (
                            <th
                                style={{
                                    width: 40,
                                    textAlign: 'center',
                                    cursor: 'pointer',
                                }}
                            >
                                <input
                                    type="checkbox"
                                    checked={allChecked}
                                    ref={(el) => {
                                        if (el) el.indeterminate = someChecked;
                                    }}
                                    onChange={handleHeaderCheck}
                                    style={{ cursor: 'pointer' }}
                                />
                            </th>
                        )}
                        {hg.headers.map((column) => {
                            const headerProps = sorting?.enabled
                                ? column.getHeaderProps(column.getSortByToggleProps())
                                : column.getHeaderProps();

                            const sortCls = sorting?.enabled && column.canSort ? ' sortable-header' : '';

                            return (
                                <th
                                    key={column.id}
                                    {...headerProps}
                                    className={(headerProps.className || '') + sortCls}
                                >
                                    <span className="sort-header-content">
                                        {column.render('Header')}
                                        {renderSortChevron(column)}
                                        {column.headerHelp}
                                    </span>
                                </th>
                            );
                        })}
                        {hasPerRowPrint && <th style={{ width: 40 }} />}
                    </tr>
                ))}
            </thead>
        );
    })();

    /* ── Table body ── */
    const isEmpty = !loading && rows.length === 0;

    const tbody = (
        <tbody {...getTableBodyProps()} className={isEmpty ? 'table-body-empty' : undefined}>
            {rows.length > 0
                ? rows.map((row) => renderRow(row))
                : !loading && (
                      <tr className="table-empty-row">
                          <td colSpan={totalColSpan} className="table-empty-cell">
                              <span className="table-empty-content">
                                  <EmptyIcon />
                                  <span className="table-empty-title">{emptyMessage}</span>
                                  {emptySubtitle && <span className="table-empty-subtitle">{emptySubtitle}</span>}
                              </span>
                          </td>
                      </tr>
                  )}
        </tbody>
    );

    /* ── Table foot ──
       Two modes:
       1. summaries prop provided → render custom footer row from that map
          (columns with an existing Footer fn take precedence)
       2. summaries NOT provided → use react‑table's footerGroups (backward compat) */

    const tfoot =
        showFooter &&
        data.length > 0 &&
        (() => {
            if (summaries) {
                // Custom footer using the summaries map
                return (
                    <tfoot>
                        <tr>
                            {hasSelectCol && <td />}
                            {columns.map((col, idx) => {
                                const summaryVal =
                                    typeof col.accessor === 'string' ? summaries[col.accessor] : undefined;

                                if (col.Footer && typeof col.Footer === 'function') {
                                    // Existing Footer renderer. `summary` es el valor de
                                    // `summaries` para esta columna (total de TODA la data
                                    // filtrada, no solo la página visible); si viene, el
                                    // Footer lo usa en lugar de reducir `data`.
                                    return (
                                        <td key={col.accessor || idx}>
                                            {col.Footer({
                                                column: col,
                                                data,
                                                rows,
                                                summary: summaryVal,
                                            })}
                                        </td>
                                    );
                                }

                                if (summaryVal !== undefined && summaryVal !== null) {
                                    return (
                                        <td key={col.accessor || idx}>
                                            <span className="summary-value">{summaryVal}</span>
                                        </td>
                                    );
                                }

                                return <td key={col.accessor || idx} />;
                            })}
                            {hasPerRowPrint && <td />}
                        </tr>
                    </tfoot>
                );
            }

            // Backward‑compatible: use react‑table footer groups
            return (
                <tfoot>
                    {footerGroups.map((group) => (
                        <tr {...group.getFooterGroupProps()} key={group.id}>
                            {hasSelectCol && <td />}
                            {group.headers.map((column) => (
                                <td {...column.getFooterProps()} key={column.id}>
                                    {column.render('Footer')}
                                </td>
                            ))}
                            {hasPerRowPrint && <td />}
                        </tr>
                    ))}
                </tfoot>
            );
        })();

    /* ── Toolbar (search + print) ── */
    const hasSearchBar = search?.enabled && search?.onSearch;
    const hasPrintBtn = print?.enabled && print?.globalEnabled !== false && print?.onGlobalPrint;

    const tableToolbar = (hasSearchBar || hasPrintBtn) && (
        <div className="table-toolbar">
            {hasSearchBar ? (
                <div className="table-search-bar">
                    <svg
                        className="table-search-icon"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                    </svg>
                    <input
                        className="table-search-input"
                        placeholder={search.placeholder || 'Buscar...'}
                        aria-label={search.ariaLabel || search.placeholder || 'Buscar...'}
                        type="search"
                        value={searchTerm}
                        onChange={handleSearchChange}
                    />
                </div>
            ) : (
                <span />
            )}
            {hasPrintBtn && (
                <div className="table-toolbar-right">
                    <button
                        type="button"
                        className="table-toolbar-btn"
                        onClick={handlePrintButtonClick}
                        title="Imprimir"
                        aria-label="Imprimir"
                    >
                        <PrintIcon />
                    </button>
                </div>
            )}
        </div>
    );

    /* ── Pagination bar ── */
    const paginationBar =
        pagination?.enabled &&
        (pagination.totalPages > 1 || pagination.totalRows != null) &&
        (() => {
            const pg = pagination;
            const pageSize = pg.pageSize ?? data.length;
            const totalRows = pg.totalRows;
            const totalPages = pg.totalPages || 1;
            const page = pg.page || 1;

            // Row-info label
            const showRowInfo = totalRows != null && totalRows > 0;
            let rowInfoLabel = '';
            let compactRowInfoLabel = '';
            if (showRowInfo) {
                const from = (page - 1) * pageSize + 1;
                const to = Math.min(page * pageSize, totalRows);
                rowInfoLabel = `Mostrando ${from}–${to} de ${totalRows} ${totalRows === 1 ? 'resultado' : 'resultados'}`;
                compactRowInfoLabel = `${from}–${to} de ${totalRows}`;
            }

            const pageNumbers = getPageNumbers(page, totalPages, 3);

            return (
                <div className="table-pagination">
                    {/* ── Row info (full on large screens, compact on small) ── */}
                    {showRowInfo && <span className="table-pagination-rowinfo">{rowInfoLabel}</span>}
                    {showRowInfo && <span className="table-pagination-rowinfo-compact">{compactRowInfoLabel}</span>}

                    {/* ── Page controls ── */}
                    {totalPages > 1 && (
                        <div className="table-pagination-controls">
                            {/* Prev */}
                            <button
                                type="button"
                                className="table-pagination-btn"
                                disabled={page <= 1}
                                onClick={() => pg.onPageChange(page - 1)}
                                aria-label="Página anterior"
                                title="Anterior"
                            >
                                <ChevronLeft />
                            </button>

                            {/* Page text (compact mode — small screens; page numbers hidden via CSS) */}
                            <span className="table-pagination-pagetext">
                                Página {page} de {totalPages}
                            </span>

                            {/* Page numbers (hidden on small screens) */}
                            {pageNumbers.map((p) =>
                                typeof p === 'string' ? (
                                    <span key={p} className="table-pagination-ellipsis">
                                        …
                                    </span>
                                ) : (
                                    <button
                                        type="button"
                                        key={p}
                                        className={`table-pagination-btn table-pagination-num${p === page ? ' active' : ''}`}
                                        onClick={() => pg.onPageChange(p)}
                                        aria-label={`Ir a página ${p}`}
                                        aria-current={p === page ? 'page' : undefined}
                                    >
                                        {p}
                                    </button>
                                ),
                            )}

                            {/* Next */}
                            <button
                                type="button"
                                className="table-pagination-btn"
                                disabled={page >= totalPages}
                                onClick={() => pg.onPageChange(page + 1)}
                                aria-label="Página siguiente"
                                title="Siguiente"
                            >
                                <ChevronRight />
                            </button>
                        </div>
                    )}
                </div>
            );
        })();

    /* ── Table element ── */
    const tableElement = (
        <table {...getTableProps()} className={['data-table', className].filter(Boolean).join(' ')}>
            {thead}
            {tbody}
            {tfoot}
        </table>
    );

    /* ── Render ── */
    const tableContainerStyle = fillHeight
        ? { flex: '1 1 auto', minHeight: 0, position: 'relative' }
        : maxHeight != null
          ? { maxHeight, position: 'relative' }
          : { position: 'relative' };

    return (
        <div
            style={fillHeight ? { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } : undefined}
        >
            {onFilter && (
                <div className="table-filter-container">
                    <input
                        className="table-filter-input"
                        onChange={(e) => onFilterDebounced(e.target.value)}
                        placeholder={filterPlaceholder}
                    />
                </div>
            )}
            {tableToolbar}
            <div
                className={`table-container${isEmpty ? ' table-empty' : ''}`}
                style={tableContainerStyle}
                role={scrollLabel ? 'region' : undefined}
                {...(scrollLabel ? { 'aria-label': scrollLabel } : {})}
                tabIndex={scrollLabel ? 0 : undefined}
            >
                {tableElement}
                {spinner}
            </div>
            {paginationBar}
            {hasPrintBtn && (
                <PrintConfigModal
                    key={printOpenCount}
                    show={showPrintConfig}
                    columns={print?.columns || columns}
                    initialOrientation={print?.defaultOrientation}
                    currencyConversion={print?.currencyConversion !== false}
                    baseCurrency={print?.baseCurrency}
                    storageKey={print?.storageKey}
                    filters={print?.filters || []}
                    onClose={() => setShowPrintConfig(false)}
                    onPrint={handlePrintConfirm}
                />
            )}
        </div>
    );
};

const ChevronLeft = () => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
        <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
    </svg>
);

const ChevronRight = () => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
        <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
    </svg>
);

const ChevronUp = () => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="10" height="10">
        <path d="M12 8l-8 8h16z" />
    </svg>
);

const ChevronDown = () => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="10" height="10">
        <path d="M12 16l8-8H4z" />
    </svg>
);

const PrintIcon = () => (
    <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <polyline points="6 9 6 2 18 2 18 9" />
        <path d="M6 12H4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2h-2" />
        <rect x="6" y="14" width="12" height="8" />
    </svg>
);

const EmptyIcon = () => (
    <svg
        className="table-empty-icon"
        xmlns="http://www.w3.org/2000/svg"
        width="44"
        height="44"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
        <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
);

const RowActionCell = React.memo(({ onPrint, rowData, isSelected, allowed = true }) => {
    const handleClick = (e) => {
        e.stopPropagation();
        onPrint(rowData);
    };

    if (!allowed) return <td />;
    return (
        <td
            style={{
                background: isSelected ? '#2d3748' : 'transparent',
                textAlign: 'center',
                width: 40,
                cursor: 'pointer',
            }}
        >
            <button
                type="button"
                className="table-row-action"
                title="Imprimir"
                aria-label="Imprimir registro"
                onClick={handleClick}
                style={{ background: 'none', border: 0, padding: 0, color: 'inherit' }}
            >
                <PrintIcon />
            </button>
        </td>
    );
});

export default Table;

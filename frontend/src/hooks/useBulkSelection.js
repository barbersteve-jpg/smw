import { useCallback, useMemo, useState } from "react";

/**
 * Generic bulk-selection hook for dashboard tables / card grids.
 *
 * Usage:
 *   const sel = useBulkSelection(visibleItems, (it) => it.id);
 *   sel.toggle(id) / sel.toggleAll() / sel.isSelected(id) / sel.selectedIds / sel.count / sel.clear()
 */
export function useBulkSelection(items, getId = (x) => x.id) {
  const [selected, setSelected] = useState(() => new Set());

  // Drop ids that are no longer visible
  const visibleIds = useMemo(() => (items || []).map(getId), [items, getId]);
  const presentSelected = useMemo(
    () => new Set([...selected].filter((id) => visibleIds.includes(id))),
    [selected, visibleIds],
  );

  const isSelected = useCallback((id) => presentSelected.has(id), [presentSelected]);
  const toggle = useCallback((id) => {
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  const selectIds = useCallback((ids) => setSelected(new Set(ids)), []);

  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => presentSelected.has(id));
  const someVisibleSelected = visibleIds.some((id) => presentSelected.has(id));

  const toggleAll = useCallback(() => {
    setSelected((s) => {
      if (visibleIds.length > 0 && visibleIds.every((id) => s.has(id))) {
        const next = new Set(s);
        visibleIds.forEach((id) => next.delete(id));
        return next;
      }
      const next = new Set(s);
      visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }, [visibleIds]);

  return {
    selectedIds: [...presentSelected],
    count: presentSelected.size,
    isSelected,
    toggle,
    toggleAll,
    clear,
    selectIds,
    allVisibleSelected,
    someVisibleSelected,
  };
}

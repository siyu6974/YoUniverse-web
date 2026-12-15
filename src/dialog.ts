/** Where a dialog may sit: the part of the screen the on-screen keyboard leaves visible. */
export function dialogFrame(screenH: number, visibleTop: number, visibleH: number): { top: number; height: number } {
  return { top: Math.max(0, visibleTop), height: Math.min(screenH, visibleH) };
}

/** Whether Enter in this field should press the dialog's main button: one-line text fields only. */
export function enterSubmits(tag: string, type: string): boolean {
  return tag === 'INPUT' && (type === 'text' || type === 'url' || type === 'search');
}

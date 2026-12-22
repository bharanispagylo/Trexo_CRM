/**
 * Returns backdrop props that only close a modal when BOTH mousedown and click
 * happen directly on the backdrop overlay (prevents closing when drag-selecting
 * text inside an input/textarea and releasing the mouse outside the modal card).
 */
export function getModalBackdropProps(onClose) {
  return {
    className: 'crm-modal-backdrop',
    onMouseDown: (e) => {
      e.currentTarget.dataset.backdropMousedown = e.target === e.currentTarget ? '1' : '0';
    },
    onClick: (e) => {
      const startedOnBackdrop = e.currentTarget.dataset.backdropMousedown === '1';
      e.currentTarget.dataset.backdropMousedown = '0';
      if (startedOnBackdrop && e.target === e.currentTarget && typeof onClose === 'function') {
        onClose();
      }
    }
  };
}

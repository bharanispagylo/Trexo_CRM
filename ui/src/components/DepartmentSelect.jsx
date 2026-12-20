import React, { useState } from 'react';

// In-app replacement for a native <select>, whose popup is drawn by the OS and can't be styled.
// Focus stays on the trigger; the highlighted option is exposed through aria-activedescendant.
export default function DepartmentSelect({ value, options, onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedIndex = Math.max(0, options.findIndex(o => o.value === value));

  const open = () => {
    setActiveIndex(selectedIndex);
    setIsOpen(true);
  };

  const choose = (index) => {
    onChange(options[index].value);
    setIsOpen(false);
  };

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        open();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': setActiveIndex(i => Math.min(i + 1, options.length - 1)); break;
      case 'ArrowUp': setActiveIndex(i => Math.max(i - 1, 0)); break;
      case 'Home': setActiveIndex(0); break;
      case 'End': setActiveIndex(options.length - 1); break;
      case 'Enter':
      case ' ': choose(activeIndex); break;
      case 'Escape': setIsOpen(false); break;
      default: return;
    }
    e.preventDefault();
  };

  return (
    <div className="saas-department-dropdown">
      <button
        type="button"
        className="saas-department-select"
        role="combobox"
        aria-label="Department"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls="department-listbox"
        aria-activedescendant={isOpen ? `department-option-${options[activeIndex].value}` : undefined}
        onClick={e => {
          e.currentTarget.focus(); // Safari doesn't focus buttons on click, and closing relies on blur
          if (isOpen) setIsOpen(false);
          else open();
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => setIsOpen(false)}
      >
        {options[selectedIndex].label}
      </button>
      {isOpen && (
        <div id="department-listbox" className="saas-department-menu" role="listbox" aria-label="Department">
          {options.map((option, index) => (
            <div
              key={option.value}
              id={`department-option-${option.value}`}
              className={`saas-department-option${index === activeIndex ? ' is-highlighted' : ''}${index === selectedIndex ? ' is-selected' : ''}`}
              role="option"
              aria-selected={index === selectedIndex}
              onMouseDown={e => e.preventDefault()} // keep focus on the trigger so blur doesn't close first
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(index)}
            >
              {option.label}
              {index === selectedIndex && (
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

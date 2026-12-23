import { useState } from 'react';

const show = (mm, factor) => (mm == null ? '' : String(Math.round((mm / factor) * 10) / 10));

/**
 * A number the user types. `value` is in the model's unit (millimetres for lengths) and `factor` is how many of those
 * one typed unit is (10 for cm). What is being typed is kept as text, so "2," or an empty field is not fought.
 */
export function NumberField({ id, label, help, value, onChange, factor = 1, suffix, min, max, nullable = false, placeholder, step = 'any' }) {
  const [text, setText] = useState(() => show(value, factor));
  const [focused, setFocused] = useState(false);
  // When the value changes from outside (another unit, an opened draft), the text follows; not while typing.
  const key = `${value}/${factor}`;
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    if (!focused) setText(show(value, factor));
  }

  const change = (t) => {
    setText(t);
    if (t.trim() === '') {
      if (nullable) onChange(null);
      return;
    }
    const n = Number(t.replace(',', '.'));
    if (!Number.isFinite(n)) return;
    const v = n * factor;
    if ((min != null && v < min) || (max != null && v > max)) return;
    onChange(v);
  };

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-input">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          step={step}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setText(show(value, factor));
          }}
          onChange={(e) => change(e.target.value)}
        />
        {suffix && <span className="suffix">{suffix}</span>}
      </div>
      {help && <p className="help">{help}</p>}
    </div>
  );
}

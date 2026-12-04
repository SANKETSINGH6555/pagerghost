/**
 * CustomInput — shorthand text field with send button.
 *
 * Lets the operator type any clinical shorthand and dispatch it through
 * the full message pipeline (encode → triage → deliver or enqueue).
 *
 * Validation:
 *   - Empty / whitespace-only input is rejected; a brief inline error
 *     "EMPTY MSG" appears next to the field and no frame is encoded.
 *
 * Submit paths:
 *   - Click the SEND button, or press Enter while the field is focused.
 *
 * After a successful submit the field is cleared.
 *
 * The component is self-contained — it needs no external props.
 */

import React, { useCallback, useState } from 'react';
import { PagerButton } from './PagerButton';
import { usePager, queue } from '../store/pagerStore';
import { encodeMessage } from '../protocol/pocsag';
import { triage, parseShorthand } from '../triage/sbarEngine';
import './pager.css';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/** No external props required — the component is self-contained. */
export interface CustomInputProps {}

export function CustomInput(_props: CustomInputProps): React.JSX.Element {
  const { state, dispatch } = usePager();
  const [inputValue, setInputValue] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = useCallback((): void => {
    // Reject blank / whitespace-only input
    if (inputValue.trim().length === 0) {
      setErrorMessage('EMPTY MSG');
      return;
    }

    setErrorMessage(null);

    const shorthand = inputValue.trim();
    const frame = encodeMessage(shorthand, 1234);
    const brief = triage(shorthand);
    const parsed = parseShorthand(shorthand);

    if (state.rfOnline) {
      dispatch({
        type: 'DELIVER_MESSAGE',
        payload: { frame, rawShorthand: shorthand, parsed, brief },
      });
    } else {
      queue.enqueue(frame, brief.severity);
    }

    setInputValue('');
  }, [inputValue, state.rfOnline, dispatch]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>): void => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      setInputValue(e.target.value);
      // Clear the error as soon as the user starts typing again
      if (errorMessage !== null) {
        setErrorMessage(null);
      }
    },
    [errorMessage],
  );

  return (
    <section
      className="custom-input"
      aria-label="Custom shorthand message input"
    >
      <div className="custom-input__label lcd-line lcd-line--label">
        CUSTOM MSG
      </div>

      <div className="custom-input__row">
        <input
          className="custom-input__field"
          type="text"
          value={inputValue}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder="ENTER SHORTHAND..."
          aria-label="Custom clinical shorthand"
          aria-invalid={errorMessage !== null}
          aria-describedby={
            errorMessage !== null ? 'custom-input-error' : undefined
          }
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="characters"
        />

        <PagerButton
          label="SEND"
          onClick={handleSubmit}
          ariaLabel="Send custom message"
        />
      </div>

      {errorMessage !== null && (
        <div
          id="custom-input-error"
          className="custom-input__error lcd-line"
          role="alert"
          aria-live="assertive"
        >
          {errorMessage}
        </div>
      )}
    </section>
  );
}

export default CustomInput;

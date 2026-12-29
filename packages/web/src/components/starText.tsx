import { Fragment } from 'react';

export const currencyStarColor = '#ffcb32';

// Keep the original text for copying and accessible button names. Only style
// the currency symbol following an amount, leaving decorative stars alone.
export function starText(text: string) {
  if (!text.includes('★')) return text;
  const parts = text.split(/(\d\s*)★/u);
  if (parts.length === 1) return text;
  return (
    <span>
      {parts.map((part, index) =>
        index % 2 === 0 ? (
          part
        ) : (
          <Fragment key={index}>
            {part}
            <span
              className="currency-star"
              style={{ color: currencyStarColor, textShadow: '0 1px 2px #56380066' }}
            >
              ★
            </span>
          </Fragment>
        ),
      )}
    </span>
  );
}

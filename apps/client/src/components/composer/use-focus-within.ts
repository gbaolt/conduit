import { useRef, useState } from 'react';

/**
 * Whether focus is inside an element. React focus events bubble out of portals, so focus in a menu the element
 * opened still counts as inside.
 */
export function useFocusWithin() {
  const [focused, setFocused] = useState(false);
  const inside = useRef(false);

  return {
    focused,
    onFocus: () => {
      inside.current = true;
      setFocused(true);
    },
    onBlur: () => {
      inside.current = false;
      // Moving focus between two elements inside blurs the first before it focuses the second.
      setTimeout(() => {
        if (!inside.current) setFocused(false);
      });
    },
  };
}

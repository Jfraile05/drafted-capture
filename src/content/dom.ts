import type { DOMContext } from '../shared/types';
import { buildCSSSelector, buildXPath } from '../shared/utils/selector';

const SENSITIVE_AUTOCOMPLETE =
  /(^|\s)(cc-[a-z-]+|one-time-code|current-password|new-password|tel(-[a-z-]+)?|email|street-address|address-line\d|postal-code|bday(-[a-z]+)?|name|given-name|family-name|additional-name|address-level\d)(\s|$)/i;
const SENSITIVE_NAME =
  /passw|pwd|card.?(num|no)|cvv|cvc|security.?code|ssn|social.?sec|passport|routing|account.?(num|no)|\bdob\b|birth|tax.?id|(first|last|full|legal|middle|given|family|sur).?name|(^|\s)name(\s|$)|address|street|zip.?code|postal|e.?mail/i;
// Any label that mentions email ("E-mail", "Email or phone"): sign-in and
// newsletter boxes are often plain text inputs.
const EMAIL_LABEL = /\be-?mail\b/i;
// A field whose whole visible label is a personal detail, for pages that give
// fields random names and ids.
const SENSITIVE_LABEL =
  /^(your\s+)?(((first|last|full|legal|middle|given|family)\s+)?name|(home\s+|mailing\s+|street\s+|billing\s+|shipping\s+)?address(\s+line\s*\d)?|street|zip(\s+code)?|postal\s+code|date\s+of\s+birth|birthday|social\s+security(\s+number)?|(phone|mobile|cell)(\s+number)?)$/i;

/** Password, card, contact, address, birthday, ID and similar fields: typed text
 *  is never stored, and the field is masked in screenshots. */
export function isSensitiveField(
  el: HTMLInputElement | HTMLTextAreaElement,
  inputType: string,
): boolean {
  if (inputType === 'password' || inputType === 'email' || inputType === 'tel') return true;
  if (SENSITIVE_AUTOCOMPLETE.test(el.getAttribute('autocomplete') ?? '')) return true;
  if (SENSITIVE_NAME.test(`${el.name} ${el.id}`)) return true;
  const labels = [
    el.labels?.[0]?.textContent,
    el.getAttribute('aria-label'),
    el.getAttribute('placeholder'),
  ];
  return labels.some(
    (text) =>
      !!text &&
      (EMAIL_LABEL.test(text) ||
        SENSITIVE_LABEL.test(
          text
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/[\s:*]+$/, ''),
        )),
  );
}

/** The page's own label for a form field: its <label>, aria-labelledby, or
 *  placeholder. Never the field's value. */
export function fieldLabel(el: Element): string | null {
  if (
    !(el instanceof HTMLInputElement) &&
    !(el instanceof HTMLTextAreaElement) &&
    !(el instanceof HTMLSelectElement)
  ) {
    return null;
  }
  let raw = '';
  const label = el.labels?.[0];
  if (label) {
    // A label can wrap the field itself; drop the controls so no value or
    // option text is read.
    const copy = label.cloneNode(true) as HTMLElement;
    for (const control of copy.querySelectorAll('input, select, textarea')) control.remove();
    raw = copy.textContent ?? '';
  }
  if (!raw.trim()) {
    raw = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
      .join(' ');
  }
  if (!raw.trim()) raw = el.getAttribute('placeholder') ?? '';
  const clean = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s:*]+$/, '');
  return clean ? clean.slice(0, 80) : null;
}

export function extractDOMContext(element: Element): DOMContext | null {
  if (
    element === document.documentElement ||
    element === document.body ||
    !document.contains(element)
  ) {
    return null;
  }

  try {
    const tag = element.tagName.toLowerCase();
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const visibility = style.visibility;
    const display = style.display;
    const visible = visibility !== 'hidden' && display !== 'none';

    const ariaRole = element.getAttribute('role');
    const ariaLabel = element.getAttribute('aria-label');

    const interactiveTags = ['a', 'button', 'input', 'select', 'textarea'];
    const interactiveRoles = ['button', 'link', 'textbox', 'checkbox', 'radio', 'tab', 'menuitem'];
    const contentEditable = element.getAttribute('contenteditable');
    const interactive =
      interactiveTags.includes(tag) ||
      (ariaRole && interactiveRoles.includes(ariaRole)) ||
      contentEditable === 'true' ||
      contentEditable === '';

    let inputType: string | null = null;
    let inputValue: string | null = null;
    let sensitive = false;

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      inputType = element instanceof HTMLInputElement ? element.type : 'textarea';
      sensitive = isSensitiveField(element, inputType);
      const value = element.value;
      if (element instanceof HTMLInputElement && element.type === 'password') {
        inputValue = value ? '•'.repeat(value.length) : '';
      } else {
        inputValue = value;
      }
    }

    const label = fieldLabel(element);

    const textNode = Array.from(element.childNodes).find(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
    );
    const text = textNode?.textContent?.trim() || null;

    return {
      selector: buildCSSSelector(element),
      xpath: buildXPath(element),
      tag,
      text,
      aria_role: ariaRole,
      aria_label: ariaLabel,
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      visible,
      interactive,
      input_type: inputType,
      input_value: inputValue,
      ...(sensitive ? { sensitive } : {}),
      ...(label ? { field_label: label } : {}),
    };
  } catch (err) {
    console.warn('[drafted.capture] extractDOMContext failed', err);
    return null;
  }
}

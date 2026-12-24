/**
 * Patch an HTML subtree in place without replacing nodes that still describe
 * the same thing. MathMarkdown streams text into an existing paragraph: the
 * closing `</p>` moves on every delta, so a string-prefix fast path misses.
 * Keeping matching element nodes lets already-hydrated diagrams/charts remain
 * connected while only changed text/attributes are touched.
 */

function hydrationKind(node: Node): 'diagram' | 'mathboard' | null {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  if (element.hasAttribute('data-jj-diagram')) return 'diagram';
  if (element.hasAttribute('data-jj-mathboard')) return 'mathboard';
  return null;
}

function sameHydrationInput(existing: Node, incoming: Node): boolean {
  const kind = hydrationKind(existing);
  if (!kind || hydrationKind(incoming) !== kind) return false;
  const a = existing as Element;
  const b = incoming as Element;
  return a.getAttribute('data-jj-source') === b.getAttribute('data-jj-source')
    && a.getAttribute('data-jj-diagram') === b.getAttribute('data-jj-diagram');
}

function canReuse(existing: Node, incoming: Node): boolean {
  if (existing.nodeType !== incoming.nodeType) return false;
  if (existing.nodeType !== Node.ELEMENT_NODE) return true;
  // A live renderer belongs to the placeholder and source together. Detach the old
  // host so its observer can be disposed and a late render cannot overwrite the new data.
  if (hydrationKind(existing) || hydrationKind(incoming)) return sameHydrationInput(existing, incoming);
  return (existing as Element).tagName === (incoming as Element).tagName
    && (existing as Element).namespaceURI === (incoming as Element).namespaceURI;
}

function syncAttributes(existing: Element, incoming: Element): void {
  for (const name of existing.getAttributeNames()) {
    if (!incoming.hasAttribute(name)) existing.removeAttribute(name);
  }
  for (const name of incoming.getAttributeNames()) {
    const value = incoming.getAttribute(name);
    if (value !== null && existing.getAttribute(name) !== value) existing.setAttribute(name, value);
  }
}

function morphNode(existing: Node, incoming: Node): void {
  if (sameHydrationInput(existing, incoming)) {
    // Hydration has replaced the placeholder children (and changed data-state).
    // The new HTML still contains the pristine placeholder for the same source;
    // leave the live instance and its state alone.
    return;
  }
  if (existing.nodeType === Node.TEXT_NODE || existing.nodeType === Node.COMMENT_NODE) {
    if (existing.nodeValue !== incoming.nodeValue) existing.nodeValue = incoming.nodeValue;
    return;
  }
  if (existing.nodeType !== Node.ELEMENT_NODE) return;
  syncAttributes(existing as Element, incoming as Element);
  morphChildren(existing, incoming);
}

function morphChildren(existingParent: Node, incomingParent: Node): void {
  let existing = existingParent.firstChild;
  let incoming = incomingParent.firstChild;
  while (incoming) {
    const incomingNext = incoming.nextSibling;
    if (!existing) {
      existingParent.appendChild(incoming.cloneNode(true));
      incoming = incomingNext;
      continue;
    }
    const existingNext = existing.nextSibling;
    if (canReuse(existing, incoming)) {
      morphNode(existing, incoming);
    } else {
      existingParent.replaceChild(incoming.cloneNode(true), existing);
    }
    existing = existingNext;
    incoming = incomingNext;
  }
  while (existing) {
    const next = existing.nextSibling;
    existingParent.removeChild(existing);
    existing = next;
  }
}

/** Parse HTML with the browser's own HTML parser, then reconcile children in place. */
export function morphHtmlIntoElement(container: Element, html: string): void {
  const template = document.createElement('template');
  template.innerHTML = html;
  morphChildren(container, template.content);
}

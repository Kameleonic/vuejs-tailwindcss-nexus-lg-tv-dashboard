// A very small stand-in for a browser page: enough to mount a real component, press its buttons and
// see what it says and where the focus is. It has no layout, so screenshots still need a browser.
import type { TestContext } from 'node:test';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { createRenderer, markRaw, nextTick, ref, type Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

export class FakeElement {
  tag: string;
  text = '';
  props: Record<string, unknown> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  style = {};
  // Enough of <video> for the live view.
  currentTime = 0;
  paused = false;
  constructor(tag: string) { this.tag = tag; markRaw(this); }
  get isConnected(): boolean { return this.tag === 'root' || Boolean(this.parent?.isConnected); }
  get disabled() { return this.props.disabled === true; }
  matches(selector: string) { return selector === ':disabled' && this.disabled; }
  /** Understands a list of tag names, which is all the app asks for on these screens. */
  closest(selector: string): FakeElement | null {
    if (selector.split(',').some((part) => part.trim() === this.tag)) return this;
    return this.parent?.closest(selector) ?? null;
  }
  focus() { if (this.isConnected && !this.disabled) page.activeElement = this; }
  removeAttribute() {}
  load() {}
  getContext() { return null; }
  getClientRects() { return []; }
  play() { return Promise.resolve(); }
  setAttribute(name: string, value: unknown) { this.props[name] = value; }
  addEventListener() {}
  removeEventListener() {}
  all(): FakeElement[] { return [this, ...this.children.flatMap((child) => child.all())]; }
  get content(): string { return `${this.text} ${this.children.map((child) => child.content).join(' ')}`.replace(/\s+/g, ' ').trim(); }
  /** What a click or key does, following Vue's listener props. */
  fire(name: string, event: object = {}) {
    const handler = this.props[name] as ((event: object) => void) | Array<(event: object) => void> | undefined;
    for (const fn of [handler].flat()) fn?.(event);
  }
  click() { if (!this.disabled) this.fire('onClick', { stopPropagation() {}, preventDefault() {} }); }
}

export const page = Object.assign(new EventTarget(), {
  hidden: false,
  body: new FakeElement('body'),
  activeElement: null as FakeElement | null,
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  documentElement: new FakeElement('html'),
  createElement: (tag: string) => new FakeElement(tag),
});

function detach(node: FakeElement) {
  if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node);
  node.parent = null;
}

const { createApp } = createRenderer<FakeElement, FakeElement>({
  createElement: (tag) => new FakeElement(tag),
  createText: (text) => Object.assign(new FakeElement('#text'), { text }),
  createComment: () => new FakeElement('#comment'),
  insert(node, parent, anchor) {
    detach(node);
    const at = anchor ? parent.children.indexOf(anchor) : -1;
    parent.children.splice(at < 0 ? parent.children.length : at, 0, node);
    node.parent = parent;
  },
  remove(node) {
    detach(node);
    if (page.activeElement === node || node.all().includes(page.activeElement as FakeElement)) page.activeElement = page.body;
  },
  setText(node, text) { node.text = text; },
  setElementText(node, text) { node.children = []; node.text = text; },
  patchProp(node, key, _before, value) { node.props[key] = value === '' && key === 'disabled' ? true : value; },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  insertStaticContent(content, parent, anchor) {
    const node = Object.assign(new FakeElement('#static'), { text: content.replace(/<[^>]*>/g, ' ') });
    this.insert(node, parent, anchor);
    return [node, node];
  },
});

// Screens close first, because leaving one still uses the page; then the globals go back.
const closing: Array<() => void> = [];
const restore: Array<() => void> = [];

export function setGlobal(name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  restore.push(() => { if (before) Object.defineProperty(globalThis, name, before); else delete (globalThis as Record<string, unknown>)[name]; });
}

export interface PressOptions { repeat?: boolean; release?: boolean }

/** A key press as a browser handles it: OK clicks the focused button unless something cancelled it. */
function press(view: EventTarget, name: string, { repeat = false, release = true }: PressOptions) {
  const target = page.activeElement ?? page.body;
  const send = (type: string) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { key: name, repeat });
    Object.defineProperty(event, 'target', { value: target });
    view.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const cancelled = send('keydown');
  if (name === 'Enter' && !cancelled && ['button', 'a'].includes(target.tag) && target.isConnected) target.click();
  if (release) send('keyup');
  return cancelled;
}

/** Installs the page. Call first, before stores are created. */
export function openPage(t: TestContext, fetchImpl: typeof fetch) {
  page.activeElement = page.body;
  page.hidden = false;
  t.after(() => { for (const list of [closing, restore]) for (const undo of list.splice(0).reverse()) undo(); });
  const view = Object.assign(new EventTarget(), { scrollTo() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  setGlobal('document', page);
  setGlobal('window', view);
  setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  setGlobal('fetch', fetchImpl);
  setGlobal('requestAnimationFrame', () => 0);
  setGlobal('cancelAnimationFrame', () => {});
  const pinia = createPinia();
  setActivePinia(pinia);
  return { pinia, window: view, press: (name: string, init: PressOptions = {}) => press(view, name, init) };
}

export async function show(component: Component, pinia: Pinia, path = '/') {
  const blank = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:any(.*)', component: blank }],
  });
  await router.push(path);
  const root = new FakeElement('root');
  const app = createApp(component);
  app.use(pinia);
  app.use(router);
  app.provide('ambienceCovered', ref(false));
  app.mount(root);
  let open = true;
  const close = () => { if (open) { open = false; app.unmount(); } };
  closing.push(close);
  await nextTick();
  return {
    router, close, root,
    text: () => root.content,
    find: (tag: string) => root.all().find((node) => node.tag === tag),
    button: (label: string) => root.all().find((node) => node.tag === 'button' && node.content.includes(label)),
  };
}

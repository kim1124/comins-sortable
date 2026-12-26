import { mount } from 'svelte';
import App from './App.svelte';
import InlineOptions from './InlineOptions.svelte';
import InlineOptionsLegacy from './InlineOptionsLegacy.svelte';

const target = document.querySelector('#app');
if (target === null) throw new Error('Missing fixture root');
const inline = new URLSearchParams(location.search).get('inline');
mount(inline === 'runes' ? InlineOptions : inline === 'legacy' ? InlineOptionsLegacy : App, { target });

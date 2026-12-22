import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

mount(App, { target: document.getElementById('app')! });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Sent when a notification is tapped while the app is open.
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    if (typeof data?.open === 'string') location.hash = data.open;
  });
  navigator.serviceWorker.register('/sw.js').catch((error) => {
    console.warn('Offline support is unavailable', error);
  });
}

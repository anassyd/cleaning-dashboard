// Shared setup for unit and component tests (jest-expo).
// No real network: a test that forgets to mock fetch fails loudly instead of calling out.
global.fetch = () => Promise.reject(new Error('Unexpected network call in a unit test'));

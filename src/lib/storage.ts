import localforage from 'localforage';

// Configure localforage
localforage.config({
  name: 'Calendula',
  storeName: 'calendar_state'
});

export const storage = {
  async saveState(key: string, value: any) {
    try {
      await localforage.setItem(key, value);
    } catch (err) {
      console.error('Error saving to localforage:', err);
    }
  },

  async loadState<T>(key: string, defaultValue: T): Promise<T> {
    try {
      const value = await localforage.getItem<T>(key);
      return value !== null ? value : defaultValue;
    } catch (err) {
      console.error('Error loading from localforage:', err);
      return defaultValue;
    }
  },

  async clearAll() {
    await localforage.clear();
  }
};

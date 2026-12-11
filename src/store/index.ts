export class Store<T> {
  constructor(
    public key: string,
    private defaultValue: T,
  ) {}

  get value(): T {
    try {
      const item = window.localStorage.getItem(this.key);
      return item !== null ? (JSON.parse(item) as T) : this.defaultValue;
    } catch {
      return this.defaultValue;
    }
  }

  set value(newValue: T) {
    try {
      if (newValue === undefined || newValue === null) {
        window.localStorage.removeItem(this.key);
      } else {
        window.localStorage.setItem(this.key, JSON.stringify(newValue));
      }
    } catch (e) {
      console.error(`Error saving key "${this.key}" to localStorage:`, e);
    }
  }
}

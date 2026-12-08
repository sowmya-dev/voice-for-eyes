import { createContext, useContext } from 'react';
import { useSelector } from 'react-redux';

// The app's action callback and the interface strings of every language.
export const UiContext = createContext({ onAction: () => {}, strings: {} });

export const useAction = () => useContext(UiContext).onAction;
export function useT() {
  const { strings } = useContext(UiContext);
  const lang = useSelector((state) => state.view.lang);
  return strings[lang] ?? strings.en ?? {};
}

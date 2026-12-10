// What the screens draw: a copy of the assistant's View and the app's device state.
// The app publishes after every change; Immer freezes what it stores, so only deep copies go in.
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { blankView } from 'voai-core/contract.js';

const slice = createSlice({
  name: 'screen',
  initialState: { view: blankView('en'), ui: { settings: {}, notices: [], panel: 'answer', cameraState: 'off', muted: false, torchOn: false, partial: '', keyNotSet: false, banner: null } },
  reducers: { publish: (_, { payload }) => payload },
});

// shortcut: state is a plain copy, so the dev-only serializable and immutable checks are off, which also keeps them out of every turn.
export const store = configureStore({
  reducer: slice.reducer,
  middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
});

let focusKey = null;
export const takeFocusKey = () => {
  const key = focusKey;
  focusKey = null;
  return key;
};

// The focused button's key is kept so a redraw that replaces the button can give focus back.
export const publish = (view, ui) => {
  focusKey = document.activeElement?.dataset?.key ?? null;
  store.dispatch(slice.actions.publish(structuredClone({ view, ui })));
};

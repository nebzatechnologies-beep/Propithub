import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

/**
 * Keeps everything inside it above the on-screen keyboard on Android.
 *
 * With edge-to-edge enabled the Android window does not shrink for the keyboard, so inputs near the bottom
 * of a screen or sheet end up hidden behind it. When the keyboard opens this view measures how far it
 * overlaps its own bottom edge and pads by exactly that amount, so the content (and any ScrollView in it)
 * ends at the keyboard's top edge. If the window already resized itself the overlap is 0 and nothing changes,
 * so it is safe on every device. iOS is left to KeyboardAvoidingView.
 *
 * `restingPaddingBottom` is the padding used while the keyboard is closed (e.g. the safe-area bottom inset);
 * it is replaced, not added to, while the keyboard is open.
 */
export interface KeyboardInsetViewProps extends ViewProps {
  restingPaddingBottom?: number;
  style?: StyleProp<ViewStyle>;
}

export const KeyboardInsetView: React.FC<KeyboardInsetViewProps> = ({ style, children, restingPaddingBottom = 0, ...rest }) => {
  const ref = useRef<View>(null);
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const keyboardTop = e.endCoordinates?.screenY;
      if (typeof keyboardTop !== 'number' || !ref.current) return;
      ref.current.measureInWindow((_x, y, _w, h) => {
        // Padding does not change this view's own frame, so (bottom - keyboardTop) is the true overlap.
        const next = Math.max(0, Math.round(y + h - keyboardTop));
        setOverlap(next);
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <View
      ref={ref}
      collapsable={false}
      {...rest}
      style={[{ flex: 1 }, style, { paddingBottom: overlap > 0 ? overlap : restingPaddingBottom }]}
    >
      {children}
    </View>
  );
};

export default KeyboardInsetView;

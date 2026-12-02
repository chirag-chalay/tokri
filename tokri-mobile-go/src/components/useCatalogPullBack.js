import { useRef } from 'react'
import { Animated } from 'react-native'
import { GestureStateManager, usePanGesture } from 'react-native-gesture-handler'
import { crossedSwipeThreshold, pullDirection } from '../lib/catalogBrowsing'

export default function useCatalogPullBack(navigation, scrollGesture) {
  const scrollOffset = useRef(0)
  const touch = useRef(null)
  const translation = useRef(new Animated.Value(0)).current
  const gesture = usePanGesture({
    runOnJS: true,
    manualActivation: true,
    maxPointers: 1,
    simultaneousWith: scrollGesture,
    onTouchesDown: (event) => {
      const point = event.allTouches[0]
      if (!point || event.allTouches.length !== 1 || scrollOffset.current > 2 ||
          !navigation.isFocused() || !navigation.canGoBack()) {
        touch.current = null
        GestureStateManager.fail(event.handlerTag)
        return
      }
      touch.current = { x: point.absoluteX, y: point.absoluteY, active: false }
    },
    onTouchesMove: (event) => {
      const start = touch.current
      const point = event.allTouches[0]
      if (!start || start.active || !point) return
      const direction = pullDirection(point.absoluteX - start.x, point.absoluteY - start.y)
      if (direction === 'fail') {
        touch.current = null
        GestureStateManager.fail(event.handlerTag)
      } else if (direction === 'pull') {
        start.active = true
        GestureStateManager.activate(event.handlerTag)
      }
    },
    onUpdate: ({ translationY }) => translation.setValue(Math.max(0, Math.min(44, translationY * 0.28))),
    onDeactivate: ({ canceled, translationY, velocityY }) => {
      Animated.timing(translation, { toValue: 0, duration: 150, useNativeDriver: true }).start()
      if (!canceled && scrollOffset.current <= 2 && crossedSwipeThreshold(translationY, velocityY) &&
          navigation.isFocused() && navigation.canGoBack()) {
        navigation.goBack()
      }
    },
    onFinalize: () => { touch.current = null },
  })
  return { gesture, translation, scrollOffset }
}

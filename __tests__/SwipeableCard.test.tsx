import React, { createRef } from 'react';
import { Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import {
  SwipeableCard,
  type SwipeableCardHandle,
} from '../src/components/SwipeableCard';

describe('SwipeableCard controls', () => {
  it('animates button-controlled swipes through one idempotent path', () => {
    const ref = createRef<SwipeableCardHandle>();
    const onSwipe = jest.fn();

    act(() => {
      create(
        <SwipeableCard ref={ref} onSwipe={onSwipe}>
          <Text>Movie</Text>
        </SwipeableCard>
      );
    });

    act(() => {
      ref.current?.swipe(true);
      ref.current?.swipe(false);
    });

    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith(true);
  });
});

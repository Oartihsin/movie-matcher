import { StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { getPosterUrl } from '../lib/tmdb';
import type { TMDBMovie } from '../types/tmdb';

interface Props {
  movie: TMDBMovie;
}

export function MovieCard({ movie }: Props) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width - 48, 382);
  if (!movie.poster_path) return null;

  return (
    <Image
      source={{ uri: getPosterUrl(movie.poster_path) }}
      style={[styles.poster, { width: cardWidth, height: cardWidth * 1.5 }]}
      contentFit="contain"
      transition={200}
    />
  );
}

const styles = StyleSheet.create({
  poster: {
    borderRadius: 20,
    alignSelf: 'center',
    backgroundColor: '#292524',
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 4px 8px rgba(0,0,0,0.3)' }
      : {
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.3,
          shadowRadius: 8,
        }),
  } as any,
});

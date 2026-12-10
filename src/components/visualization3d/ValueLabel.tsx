import React from 'react';
import { Text } from '@react-three/drei';
import { formatVisualValue } from '../../utils/formatVisualValue';

interface ValueLabelProps {
  name?: string;
  value: unknown;
}

export const ValueLabel: React.FC<ValueLabelProps> = ({ name, value }) => {
  // Format string or primitive cleanly without any stray newline characters
  const formattedValue = React.useMemo(() => {
    if (value === undefined) return '';
    if (value === null) return 'None';
    if (typeof value === 'boolean') return value ? 'True' : 'False';
    if (typeof value === 'string') {
      const cleaned = value.replace(/[\r\n]+/g, '');
      if (cleaned === '') return '""';
      if (!isNaN(Number(cleaned))) {
        return formatVisualValue(cleaned);
      }
      return cleaned;
    }
    if (typeof value === 'number') return formatVisualValue(value);
    if (typeof value === 'object') {
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    }
    return formatVisualValue(value);
  }, [value]);

  return (
    <group>
      {/* 1. Variable Name: positioned clearly above the orb */}
      {name && (
        <group position={[0, 1.35, 0]}>
          {/* Subtle neon backdrop/glow pill marker */}
          <mesh position={[0, 0, -0.02]}>
            <planeGeometry args={[Math.max(0.6, name.length * 0.18 + 0.3), 0.32]} />
            <meshBasicMaterial
              color="#041209"
              transparent
              opacity={0.8}
            />
          </mesh>
          <mesh position={[0, 0, -0.01]}>
            <planeGeometry args={[Math.max(0.6, name.length * 0.18 + 0.3), 0.32]} />
            <meshBasicMaterial
              color="#00ff66"
              wireframe
              transparent
              opacity={0.3}
            />
          </mesh>
          <Text
            fontSize={0.22}
            color="#86efac"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.06}
            fontWeight="bold"
            renderOrder={60}
            material-depthTest={false}
          >
            {name}
          </Text>
        </group>
      )}

      {/* 2. Value: large, readable, centered visually with the orb */}
      <group position={[0, 0, 0.1]}>
        {/* Subtle dark backdrop lens to guarantee absolute contrast against 3D highlights */}
        <mesh position={[0, 0, -0.02]}>
          <circleGeometry args={[0.42, 32]} />
          <meshBasicMaterial
            color="#020804"
            transparent
            opacity={0.55}
          />
        </mesh>
        <Text
          fontSize={0.52}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          letterSpacing={0.02}
          renderOrder={100}
          material-depthTest={false}
        >
          {formattedValue}
        </Text>
      </group>
    </group>
  );
};

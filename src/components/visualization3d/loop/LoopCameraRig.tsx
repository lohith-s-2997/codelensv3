import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  ActiveConditionalState,
  ActiveLoopState,
  PlaybackStatus,
} from '../../../types/visualization';
import {
  DEFAULT_CHAMBER_CAMERA_POS,
  DEFAULT_CHAMBER_CAMERA_TARGET,
} from './loopTrackMath';
import { getNestedLoopCameraPose } from './nestedLoopTrackMath';
import { getDecisionCameraPose } from '../decision/decisionTrackMath';
import { clampDelta, dampVector3 } from '../motion/MotionUtils';

interface LoopCameraRigProps {
  activeLoop?: ActiveLoopState | null;
  activeConditional?: ActiveConditionalState | null;
  getPhaseProgress?: () => number;
  playbackStatus?: PlaybackStatus;
  orbitControlsRef: React.RefObject<OrbitControlsImpl | null>;
  replayKey?: number;
  runId?: number;
}

const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();

export const LoopCameraRig: React.FC<LoopCameraRigProps> = ({
  activeLoop = null,
  activeConditional = null,
  getPhaseProgress,
  playbackStatus = 'idle',
  orbitControlsRef,
  replayKey = 0,
  runId = 0,
}) => {
  const { camera } = useThree();
  const manualOverrideRef = useRef<boolean>(false);
  const wasInRigStageRef = useRef<boolean>(false);
  const restoringDefaultRef = useRef<boolean>(false);
  const stepSettlingRef = useRef<boolean>(false);
  const prevPlaybackStatusRef = useRef<PlaybackStatus>(playbackStatus);
  const playbackStatusRef = useRef<PlaybackStatus>(playbackStatus);
  playbackStatusRef.current = playbackStatus;

  // Listen for manual user orbit/zoom interactions so we never fight the user while inspecting
  useEffect(() => {
    const controls = orbitControlsRef.current;
    if (!controls) return;

    const handleUserStart = () => {
      manualOverrideRef.current = true;
      restoringDefaultRef.current = false;
      stepSettlingRef.current = false;
    };

    controls.addEventListener('start', handleUserStart);
    return () => {
      controls.removeEventListener('start', handleUserStart);
    };
  }, [orbitControlsRef]);

  // Re-engage synchronized choreography on step change, replay, or new run
  const activeEventId = activeLoop?.eventId ?? activeConditional?.eventId ?? null;
  const isInCinematicStage = activeLoop !== null || activeConditional !== null;

  useEffect(() => {
    if (isInCinematicStage) {
      wasInRigStageRef.current = true;
      restoringDefaultRef.current = false;
      manualOverrideRef.current = false;
      // Only settle if not actively playing (e.g. Next/Back/Complete)
      stepSettlingRef.current = playbackStatusRef.current !== 'playing';
    } else if (wasInRigStageRef.current) {
      wasInRigStageRef.current = false;
      restoringDefaultRef.current = true;
      manualOverrideRef.current = false;
      stepSettlingRef.current = false;
    }
  }, [activeEventId, replayKey, runId, isInCinematicStage]);

  useEffect(() => {
    const prevStatus = prevPlaybackStatusRef.current;
    prevPlaybackStatusRef.current = playbackStatus;

    if (playbackStatus === 'playing') {
      if (isInCinematicStage) {
        manualOverrideRef.current = false;
      }
      stepSettlingRef.current = false;
    } else if (prevStatus === 'playing' && playbackStatus === 'paused') {
      // Freeze camera immediately when user pauses mid-playback
      stepSettlingRef.current = false;
    }
  }, [playbackStatus, isInCinematicStage]);

  useFrame((_, delta) => {
    const controls = orbitControlsRef.current;
    const dt = clampDelta(delta, 0.05);
    if (dt === 0) return;

    if (activeLoop || activeConditional) {
      if (manualOverrideRef.current) return;

      // Freeze scripted camera motion when paused unless settling onto a Next/Back step
      if (playbackStatus === 'paused' && !stepSettlingRef.current) {
        return;
      }

      if (activeLoop) {
        const progress = getPhaseProgress ? getPhaseProgress() : activeLoop.progress;
        getNestedLoopCameraPose(activeLoop, progress, _desiredPos, _desiredTarget);
      } else if (activeConditional) {
        const progress = getPhaseProgress
          ? getPhaseProgress()
          : activeConditional.progress;
        getDecisionCameraPose(
          activeConditional,
          progress,
          _desiredPos,
          _desiredTarget
        );
      }

      // Faster damping when stepping cleanly onto a paused frame; silky glide during playback
      const dampLambda = playbackStatus === 'playing' ? 5.0 : 9.5;
      dampVector3(camera.position, _desiredPos, dampLambda, dt);

      if (controls) {
        dampVector3(controls.target, _desiredTarget, dampLambda, dt);
        controls.update();
      } else {
        camera.lookAt(_desiredTarget);
      }

      if (playbackStatus !== 'playing') {
        const posDist = camera.position.distanceTo(_desiredPos);
        const targetDist = controls ? controls.target.distanceTo(_desiredTarget) : 0;
        if (posDist < 0.01 && targetDist < 0.01) {
          camera.position.copy(_desiredPos);
          if (controls) {
            controls.target.copy(_desiredTarget);
            controls.update();
          }
          stepSettlingRef.current = false;
        }
      }
      return;
    }

    if (restoringDefaultRef.current) {
      const restoreLambda = 6.5;
      dampVector3(camera.position, DEFAULT_CHAMBER_CAMERA_POS, restoreLambda, dt);

      if (controls) {
        dampVector3(controls.target, DEFAULT_CHAMBER_CAMERA_TARGET, restoreLambda, dt);
        controls.update();
      } else {
        camera.lookAt(DEFAULT_CHAMBER_CAMERA_TARGET);
      }

      const posDist = camera.position.distanceTo(DEFAULT_CHAMBER_CAMERA_POS);
      const targetDist = controls
        ? controls.target.distanceTo(DEFAULT_CHAMBER_CAMERA_TARGET)
        : 0;
      if (posDist < 0.02 && targetDist < 0.02) {
        camera.position.copy(DEFAULT_CHAMBER_CAMERA_POS);
        if (controls) {
          controls.target.copy(DEFAULT_CHAMBER_CAMERA_TARGET);
          controls.update();
        }
        restoringDefaultRef.current = false;
      }
    }
  });

  return null;
};


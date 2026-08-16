/**
 * Pose Tracker & Computer Vision Kinematics for Boxing Prototype
 * Tracks upper body (wrists, elbows, shoulders) and handles punch velocity/depth & guard zones
 */

export class PoseTracker {
  constructor() {
    this.history = {
      leftWrist: [],
      rightWrist: []
    };
    this.maxHistory = 6;
  }

  /**
   * Process raw MediaPipe landmarks into upper-body screen coordinate kinematics
   */
  processLandmarks(landmarks, width, height) {
    if (!landmarks || landmarks.length < 17) return null;

    // Landmark indices from MediaPipe Pose
    // 0: nose, 11: left_shoulder, 12: right_shoulder, 13: left_elbow, 14: right_elbow, 15: left_wrist, 16: right_wrist
    // NOTE: For mirrored webcam, flip X coordinate: mirroredX = (1 - x)
    const getJoint = (idx) => {
      const lm = landmarks[idx];
      return {
        x: (1 - lm.x) * width,
        y: lm.y * height,
        z: lm.z, // Normalized depth (negative = closer to camera)
        visibility: lm.visibility ?? 1.0
      };
    };

    const leftWrist = getJoint(15);
    const rightWrist = getJoint(16);
    const leftElbow = getJoint(13);
    const rightElbow = getJoint(14);
    const leftShoulder = getJoint(11);
    const rightShoulder = getJoint(12);
    const nose = getJoint(0);

    const now = performance.now();

    // Track wrist velocity & depth dynamics
    this.recordWristHistory('leftWrist', leftWrist, now);
    this.recordWristHistory('rightWrist', rightWrist, now);

    const leftKinematics = this.computeKinematics('leftWrist', leftShoulder, leftElbow, leftWrist);
    const rightKinematics = this.computeKinematics('rightWrist', rightShoulder, rightElbow, rightWrist);

    return {
      leftWrist,
      rightWrist,
      leftElbow,
      rightElbow,
      leftShoulder,
      rightShoulder,
      nose,
      leftKinematics,
      rightKinematics
    };
  }

  recordWristHistory(key, joint, now) {
    const list = this.history[key];
    list.push({ ...joint, time: now });
    if (list.length > this.maxHistory) {
      list.shift();
    }
  }

  computeKinematics(key, shoulder, elbow, wrist) {
    const list = this.history[key];
    if (list.length < 2) {
      return { speed2D: 0, velocityZ: 0, extensionRatio: 0.5, isPunchingForward: false };
    }

    const latest = list[list.length - 1];
    const prev = list[0];
    const dt = (latest.time - prev.time) / 1000;

    if (dt <= 0) return { speed2D: 0, velocityZ: 0, extensionRatio: 0.5, isPunchingForward: false };

    // 2D pixel speed
    const dx = latest.x - prev.x;
    const dy = latest.y - prev.y;
    const speed2D = Math.sqrt(dx * dx + dy * dy) / dt;

    // Depth velocity (dz/dt) - negative means moving rapidly toward camera (punching)
    const dz = latest.z - prev.z;
    const velocityZ = dz / dt;

    // Arm extension ratio (shoulder-to-wrist distance / (upper arm + forearm length))
    const dUpperArm = Math.hypot(elbow.x - shoulder.x, elbow.y - shoulder.y);
    const dForearm = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y);
    const dTotalArm = Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y);
    const maxArmSpan = Math.max(1, dUpperArm + dForearm);
    const extensionRatio = Math.min(1.0, dTotalArm / maxArmSpan);

    // Punch strike condition: Hand is close to screen, moving forward rapidly, or fully extended
    const isPunchingForward = (latest.z < -0.10) || (velocityZ < -0.30) || (extensionRatio > 0.72) || (speed2D > 500);

    return {
      speed2D,
      velocityZ,
      extensionRatio,
      isPunchingForward
    };
  }

  /**
   * Check whether wrists are inside the predefined Guard Zones (Home Base)
   */
  checkGuardZones(leftWrist, rightWrist, width, height) {
    // Guard Box Dimensions (Mirrored viewport coordinates)
    const leftGuardBox = {
      xMin: width * 0.12,
      xMax: width * 0.40,
      yMin: height * 0.58,
      yMax: height * 0.94
    };

    const rightGuardBox = {
      xMin: width * 0.60,
      xMax: width * 0.88,
      yMin: height * 0.58,
      yMax: height * 0.94
    };

    const isLeftIn = leftWrist && (
      leftWrist.x >= leftGuardBox.xMin &&
      leftWrist.x <= leftGuardBox.xMax &&
      leftWrist.y >= leftGuardBox.yMin &&
      leftWrist.y <= leftGuardBox.yMax
    );

    const isRightIn = rightWrist && (
      rightWrist.x >= rightGuardBox.xMin &&
      rightWrist.x <= rightGuardBox.xMax &&
      rightWrist.y >= rightGuardBox.yMin &&
      rightWrist.y <= rightGuardBox.yMax
    );

    return {
      isLeftIn: Boolean(isLeftIn),
      isRightIn: Boolean(isRightIn),
      isFullyGuarded: Boolean(isLeftIn && isRightIn),
      leftGuardBox,
      rightGuardBox
    };
  }

  /**
   * Check collision between wrist coordinate and floating target
   */
  checkTargetHit(wrist, kinematics, target, now) {
    if (!wrist || !target) return false;

    const renderPos = target.getRenderPos(now);
    const gloveRadius = 38; // Virtual boxing glove collision radius
    const totalHitRadius = renderPos.radius + gloveRadius;

    const dx = wrist.x - renderPos.x;
    const dy = wrist.y - renderPos.y;
    const distSq = dx * dx + dy * dy;

    if (distSq <= totalHitRadius * totalHitRadius) {
      // Must be a forward punch strike rather than passive hover
      // Power targets require stronger extension or punch depth
      const minExtension = target.type === 'power' ? 0.70 : 0.58;
      const minSpeed = target.type === 'speed' ? 350 : 200;

      const isStrike = kinematics.isPunchingForward || 
                       kinematics.extensionRatio >= minExtension || 
                       kinematics.speed2D >= minSpeed ||
                       wrist.z < -0.08;

      if (isStrike) {
        return {
          hit: true,
          hitX: renderPos.x,
          hitY: renderPos.y,
          speed: kinematics.speed2D,
          targetType: target.type
        };
      }
    }

    return false;
  }
}

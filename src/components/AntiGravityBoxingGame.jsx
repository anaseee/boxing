import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Shield, 
  Flame, 
  Zap, 
  Timer as TimerIcon, 
  Trophy, 
  RotateCcw, 
  Volume2, 
  VolumeX, 
  Camera, 
  AlertTriangle,
  Play,
  Pause,
  Award,
  Sparkles
} from 'lucide-react';
import { soundEngine } from '../utils/audio';
import { Target, Particle, Shockwave, FloatingText } from '../utils/physics';
import { PoseTracker } from '../utils/poseTracker';

export default function AntiGravityBoxingGame() {
  // Game states: 'loading' | 'ready' | 'playing' | 'paused' | 'gameover' | 'error'
  const [gameState, setGameState] = useState('loading');
  const [loadingStatus, setLoadingStatus] = useState('Initializing AI Pose Model & Camera...');
  const [errorMessage, setErrorMessage] = useState(null);
  
  // HUD state variables
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [punchSpeed, setPunchSpeed] = useState(0);
  const [topSpeed, setTopSpeed] = useState(0);
  const [totalHits, setTotalHits] = useState(0);
  const [guardStatus, setGuardStatus] = useState('guarded'); // 'guarded' | 'striking' | 'warning'
  const [isMuted, setIsMuted] = useState(false);

  // DOM Refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  // Engine Refs (to avoid stale closures in requestAnimationFrame)
  const animFrameIdRef = useRef(null);
  const poseModelRef = useRef(null);
  const poseTrackerRef = useRef(new PoseTracker());
  const targetsRef = useRef([]);
  const particlesRef = useRef([]);
  const shockwavesRef = useRef([]);
  const floatingTextsRef = useRef([]);
  
  const lastFrameTimeRef = useRef(performance.now());
  const lastPunchTimeRef = useRef(0);
  const lastGuardAlarmTimeRef = useRef(0);
  const isGuardedRef = useRef(true);
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  // Sound toggle
  const toggleMute = () => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    soundEngine.setMuted(nextMute);
  };

  // ========================================================
  // 1. SETUP WEBCAM & MEDIAPIPE POSE DETECTION MODEL
  // ========================================================
  useEffect(() => {
    let isMounted = true;
    let cameraStream = null;

    const setupAIAndCamera = async () => {
      try {
        setLoadingStatus('Requesting webcam access...');
        
        // 1. Request webcam video stream
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user'
          },
          audio: false
        });

        if (!isMounted) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }

        cameraStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await new Promise((resolve) => {
            videoRef.current.onloadedmetadata = () => {
              videoRef.current.play();
              resolve();
            };
          });
        }

        setLoadingStatus('Loading MediaPipe Pose AI Detection Engine...');

        // 2. Initialize MediaPipe Pose Model
        // Check if window.Pose is available (via CDN script in index.html) or dynamically load
        const PoseClass = window.Pose;
        if (!PoseClass) {
          throw new Error('MediaPipe Pose script failed to load. Please check network connection.');
        }

        const pose = new PoseClass({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`
        });

        pose.setOptions({
          modelComplexity: 1,
          smoothLandmarks: true,
          enableSegmentation: false,
          smoothSegmentation: false,
          minDetectionConfidence: 0.55,
          minTrackingConfidence: 0.55
        });

        pose.onResults((results) => {
          if (!isMounted) return;
          latestLandmarksRef.current = results.poseLandmarks || null;
        });

        poseModelRef.current = pose;
        setGameState('ready');
      } catch (err) {
        console.error('Camera or Pose init failed:', err);
        if (isMounted) {
          setGameState('error');
          if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            setErrorMessage('Camera access was denied. Please allow webcam permissions to play.');
          } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            setErrorMessage('No webcam device found. Please connect a webcam.');
          } else {
            setErrorMessage(err.message || 'Failed to initialize computer vision tracking.');
          }
        }
      }
    };

    setupAIAndCamera();

    return () => {
      isMounted = false;
      if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
      }
      if (poseModelRef.current) {
        poseModelRef.current.close();
      }
    };
  }, []);

  // Shared ref for latest AI tracking landmarks
  const latestLandmarksRef = useRef(null);

  // ========================================================
  // 2. TARGET SPAWNING LOGIC
  // ========================================================
  const spawnTarget = useCallback((width, height) => {
    const targetCount = targetsRef.current.length;
    if (targetCount >= 4) return;

    const id = Date.now() + Math.random();
    // 60% Standard, 25% Speed, 15% Power
    const rand = Math.random();
    const type = rand > 0.85 ? 'power' : rand > 0.60 ? 'speed' : 'standard';

    const newTarget = new Target(id, width, height, type);
    targetsRef.current.push(newTarget);
  }, []);

  // ========================================================
  // 3. START GAME / RESTART ROUND
  // ========================================================
  const startGame = () => {
    soundEngine.init();
    soundEngine.playRoundBell();
    
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setTimeLeft(60);
    setTotalHits(0);
    setTopSpeed(0);
    setGuardStatus('guarded');
    
    targetsRef.current = [];
    particlesRef.current = [];
    shockwavesRef.current = [];
    floatingTextsRef.current = [];
    lastPunchTimeRef.current = 0;
    
    setGameState('playing');
  };

  // Timer countdown
  useEffect(() => {
    if (gameState !== 'playing') return;
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          soundEngine.playRoundBell();
          setGameState('gameover');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [gameState]);

  // ========================================================
  // 4. MAIN GAME LOOP & COMPUTER VISION PIPELINE (60 FPS)
  // ========================================================
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    const ctx = canvas.getContext('2d');
    let isProcessingPose = false;

    const gameLoop = async (timestamp) => {
      const now = performance.now();
      const dt = Math.min((now - lastFrameTimeRef.current) / 1000, 0.1);
      lastFrameTimeRef.current = now;

      // Ensure canvas resolution matches display aspect ratio
      const width = canvas.width;
      const height = canvas.height;

      // 1. Send video frame to MediaPipe Pose in background
      if (
        poseModelRef.current && 
        video.readyState >= 2 && 
        !isProcessingPose &&
        (gameStateRef.current === 'playing' || gameStateRef.current === 'ready')
      ) {
        isProcessingPose = true;
        poseModelRef.current.send({ image: video })
          .catch(() => {})
          .finally(() => {
            isProcessingPose = false;
          });
      }

      // 2. Clear canvas
      ctx.clearRect(0, 0, width, height);

      // 3. Render Mirrored Webcam Background
      if (video.readyState >= 2) {
        ctx.save();
        // Mirror the webcam feed horizontally so user sees self like a mirror
        ctx.scale(-1, 1);
        ctx.drawImage(video, -width, 0, width, height);
        ctx.restore();

        // Dark sci-fi overlay to make glowing neon targets punchy
        ctx.fillStyle = 'rgba(3, 7, 18, 0.45)';
        ctx.fillRect(0, 0, width, height);
      }

      // Process Upper-Body Pose Kinematics
      const poseData = poseTrackerRef.current.processLandmarks(
        latestLandmarksRef.current,
        width,
        height
      );

      let guardCheck = null;
      if (poseData) {
        const { leftWrist, rightWrist, leftElbow, rightElbow, leftShoulder, rightShoulder } = poseData;

        // 4. Draw Upper-Body Skeleton Laser Bones
        drawUpperBodySkeleton(ctx, leftShoulder, rightShoulder, leftElbow, rightElbow, leftWrist, rightWrist);

        // 5. Draw Guard Zones (Chin Home Base)
        guardCheck = poseTrackerRef.current.checkGuardZones(leftWrist, rightWrist, width, height);
        drawGuardZones(ctx, guardCheck, width, height);

        // Guard status state machine
        if (gameStateRef.current === 'playing') {
          handleGuardStateMachine(guardCheck, now);
        }

        // 6. Draw Glowing Boxing Glove Cursors at Left & Right Wrists
        drawBoxingGlove(ctx, leftWrist, '#00f0ff', poseData.leftKinematics, 'L');
        drawBoxingGlove(ctx, rightWrist, '#ff0055', poseData.rightKinematics, 'R');

        // Update real-time punch speedometer
        const currentMaxSpeed = Math.max(poseData.leftKinematics.speed2D, poseData.rightKinematics.speed2D) / 100;
        setPunchSpeed(currentMaxSpeed.toFixed(1));
        setTopSpeed(prev => Math.max(prev, currentMaxSpeed));

        // 7. Punch Collision Detection with Floating Targets
        if (gameStateRef.current === 'playing') {
          handlePunchCollisions(poseData, now);
        }
      }

      // 8. Update & Draw Anti-Gravity Floating Targets
      if (gameStateRef.current === 'playing') {
        // Maintain target count
        if (targetsRef.current.length < 3 && Math.random() < 0.05) {
          spawnTarget(width, height);
        }

        // Update target zero-gravity drift and boundary bounces
        targetsRef.current = targetsRef.current.filter(target => {
          const alive = target.update(dt, width, height, now);
          if (alive) {
            target.draw(ctx, now);
            return true;
          }
          return false;
        });

        // 9. Update & Draw Particles, Shockwaves, and Floating Damage Text
        particlesRef.current = particlesRef.current.filter(p => {
          const alive = p.update(dt);
          if (alive) p.draw(ctx);
          return alive;
        });

        shockwavesRef.current = shockwavesRef.current.filter(sw => {
          const alive = sw.update(dt);
          if (alive) sw.draw(ctx);
          return alive;
        });

        floatingTextsRef.current = floatingTextsRef.current.filter(ft => {
          const alive = ft.update(dt);
          if (alive) ft.draw(ctx);
          return alive;
        });
      }

      // Next frame
      animFrameIdRef.current = requestAnimationFrame(gameLoop);
    };

    animFrameIdRef.current = requestAnimationFrame(gameLoop);

    return () => {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
      }
    };
  }, [spawnTarget]);

  // ========================================================
  // 5. GUARD STATE MACHINE LOGIC
  // ========================================================
  const handleGuardStateMachine = (guardCheck, now) => {
    const { isFullyGuarded } = guardCheck;
    const timeSinceLastPunch = (now - lastPunchTimeRef.current) / 1000;

    if (isFullyGuarded) {
      if (!isGuardedRef.current && lastPunchTimeRef.current > 0) {
        // Player returned to guard after a strike!
        soundEngine.playComboChime(1);
        floatingTextsRef.current.push(
          new FloatingText('GUARD SECURED! +50', window.innerWidth * 0.5, window.innerHeight * 0.75, '#00ff66')
        );
        setScore(s => s + 50);
      }
      isGuardedRef.current = true;
      setGuardStatus('guarded');
    } else {
      isGuardedRef.current = false;
      // If player punched a target, they have a 1.4s grace window to return fists to chin guard
      if (lastPunchTimeRef.current > 0 && timeSinceLastPunch > 1.4) {
        setGuardStatus('warning');
        // Play warning buzzer alarm periodically
        if (now - lastGuardAlarmTimeRef.current > 900) {
          soundEngine.playWarning();
          lastGuardAlarmTimeRef.current = now;
        }
      } else {
        setGuardStatus('striking');
      }
    }
  };

  // ========================================================
  // 6. PUNCH COLLISION LOGIC
  // ========================================================
  const handlePunchCollisions = (poseData, now) => {
    const { leftWrist, rightWrist, leftKinematics, rightKinematics } = poseData;
    const tracker = poseTrackerRef.current;

    targetsRef.current.forEach((target, index) => {
      // Check left fist strike
      const leftHit = tracker.checkTargetHit(leftWrist, leftKinematics, target, now);
      // Check right fist strike
      const rightHit = tracker.checkTargetHit(rightWrist, rightKinematics, target, now);

      const hitResult = leftHit || rightHit;

      if (hitResult && hitResult.hit) {
        // 1. Play synthesized punch sound with power scaling
        soundEngine.playPunch(target.type === 'power' ? 1.4 : 1.0);

        // 2. Spawn Particle Explosion & Shockwave
        const particleCount = target.type === 'power' ? 32 : 20;
        for (let i = 0; i < particleCount; i++) {
          particlesRef.current.push(
            new Particle(hitResult.hitX, hitResult.hitY, target.colors.primary, 1.2)
          );
        }
        shockwavesRef.current.push(
          new Shockwave(hitResult.hitX, hitResult.hitY, target.colors.primary, 110)
        );

        // 3. Compute Score & Multipliers
        const basePoints = target.type === 'power' ? 250 : target.type === 'speed' ? 150 : 100;
        setCombo(currentCombo => {
          const nextCombo = currentCombo + 1;
          setMaxCombo(m => Math.max(m, nextCombo));
          const multiplier = Math.min(4, 1 + Math.floor(nextCombo / 5) * 0.5);
          const earnedScore = Math.round(basePoints * multiplier);
          
          setScore(s => s + earnedScore);
          setTotalHits(h => h + 1);

          // Spawn floating score indicator
          const textLabel = nextCombo > 1 ? `+${earnedScore} (${nextCombo}x COMBO!)` : `+${earnedScore}`;
          floatingTextsRef.current.push(
            new FloatingText(textLabel, hitResult.hitX, hitResult.hitY - 20, target.colors.primary)
          );

          if (nextCombo % 5 === 0) {
            soundEngine.playComboChime(multiplier);
          }

          return nextCombo;
        });

        // 4. Update punch timestamps
        lastPunchTimeRef.current = now;

        // 5. Remove hit target
        targetsRef.current.splice(index, 1);
      }
    });
  };

  // ========================================================
  // 7. CANVAS RENDERING HELPERS
  // ========================================================
  const drawUpperBodySkeleton = (ctx, ls, rs, le, re, lw, rw) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.4)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#00f0ff';

    const drawBone = (p1, p2) => {
      if (!p1 || !p2) return;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    };

    // Shoulders
    drawBone(ls, rs);
    // Left Arm (Shoulder -> Elbow -> Wrist)
    drawBone(ls, le);
    drawBone(le, lw);
    // Right Arm (Shoulder -> Elbow -> Wrist)
    drawBone(rs, re);
    drawBone(re, rw);

    ctx.restore();
  };

  const drawGuardZones = (ctx, guardCheck, width, height) => {
    const { leftGuardBox, rightGuardBox, isLeftIn, isRightIn } = guardCheck;

    const renderBox = (box, isIn, label) => {
      const color = isIn ? '#00ff66' : guardStatus === 'warning' ? '#ef4444' : '#00f0ff';
      const fill = isIn ? 'rgba(0, 255, 102, 0.18)' : 'rgba(15, 23, 42, 0.4)';

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 8]);
      ctx.fillStyle = fill;
      ctx.shadowBlur = isIn ? 20 : 8;
      ctx.shadowColor = color;

      const w = box.xMax - box.xMin;
      const h = box.yMax - box.yMin;

      // Rounded rect guard base
      ctx.beginPath();
      ctx.roundRect(box.xMin, box.yMin, w, h, 16);
      ctx.fill();
      ctx.stroke();

      // Guard label
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      ctx.fillStyle = color;
      ctx.font = 'bold 13px "Orbitron", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, box.xMin + w / 2, box.yMin + 26);
      ctx.fillText(isIn ? '🛡️ GUARDED' : 'FIST HERE', box.xMin + w / 2, box.yMax - 20);
      ctx.restore();
    };

    renderBox(leftGuardBox, isLeftIn, 'LEFT GUARD (CHIN)');
    renderBox(rightGuardBox, isRightIn, 'RIGHT GUARD (CHIN)');
  };

  const drawBoxingGlove = (ctx, wrist, color, kinematics, handLabel) => {
    if (!wrist) return;
    const isPunching = kinematics.isPunchingForward;
    const radius = isPunching ? 34 : 26;

    ctx.save();
    // Outer punch aura
    ctx.shadowBlur = isPunching ? 30 : 15;
    ctx.shadowColor = color;

    // Glowing Glove Orb
    ctx.fillStyle = isPunching ? '#ffffff' : color;
    ctx.beginPath();
    ctx.arc(wrist.x, wrist.y, radius, 0, Math.PI * 2);
    ctx.fill();

    // Glove ring
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(wrist.x, wrist.y, radius + 6, 0, Math.PI * 2);
    ctx.stroke();

    // Hand label (L / R)
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#030712';
    ctx.font = '900 14px "Orbitron", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(handLabel, wrist.x, wrist.y);

    ctx.restore();
  };

  // Adjust canvas dimensions to match viewport on resize
  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current && containerRef.current) {
        canvasRef.current.width = containerRef.current.clientWidth;
        canvasRef.current.height = containerRef.current.clientHeight;
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <div 
      ref={containerRef}
      className="relative w-screen h-screen bg-slate-950 flex flex-col items-center justify-center overflow-hidden font-outfit select-none"
    >
      {/* Hidden Webcam Source Video */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className="hidden"
      />

      {/* Main Hardware-Accelerated Game Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover"
      />

      {/* Scanline CRT overlay for arcade feel */}
      <div className="absolute inset-0 scanlines pointer-events-none opacity-40"></div>
      <div className="absolute inset-0 vignette-overlay pointer-events-none"></div>

      {/* ======================================================== */}
      {/* TOP HUD HEADER */}
      {/* ======================================================== */}
      <header className="absolute top-0 left-0 right-0 p-4 z-20 flex items-center justify-between pointer-events-none">
        {/* Brand & Mode */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-900/85 backdrop-blur-md border border-cyan-500/40 px-4 py-2 rounded-xl shadow-lg glow-cyan">
            <Flame className="w-6 h-6 text-cyan-400 animate-pulse" />
            <div>
              <h1 className="font-orbitron font-extrabold text-sm tracking-wider text-cyan-300">
                ANTI-GRAVITY BOXING
              </h1>
              <p className="text-[10px] text-cyan-400/80 font-mono tracking-widest">
                AI COMPUTER VISION PROTOTYPE
              </p>
            </div>
          </div>
        </div>

        {/* Real-time Game Statistics */}
        <div className="flex items-center gap-3">
          {/* Score */}
          <div className="flex flex-col items-center bg-slate-900/85 backdrop-blur-md border border-slate-700/60 px-5 py-2 rounded-xl shadow-lg min-w-[100px]">
            <span className="text-[10px] tracking-widest text-slate-400 font-bold uppercase">SCORE</span>
            <span className="font-orbitron font-black text-2xl text-cyan-300 text-glow-cyan">
              {score}
            </span>
          </div>

          {/* Combo Multiplier */}
          <div className="flex flex-col items-center bg-slate-900/85 backdrop-blur-md border border-amber-500/40 px-5 py-2 rounded-xl shadow-lg min-w-[90px] glow-yellow">
            <span className="text-[10px] tracking-widest text-amber-400 font-bold uppercase flex items-center gap-1">
              <Zap className="w-3 h-3" /> COMBO
            </span>
            <span className="font-orbitron font-black text-2xl text-amber-300 text-glow-yellow">
              {combo}x
            </span>
          </div>

          {/* Punch Speed */}
          <div className="flex flex-col items-center bg-slate-900/85 backdrop-blur-md border border-magenta-500/40 px-5 py-2 rounded-xl shadow-lg min-w-[110px]">
            <span className="text-[10px] tracking-widest text-pink-400 font-bold uppercase">SPEED</span>
            <span className="font-orbitron font-black text-2xl text-pink-300 text-glow-magenta">
              {punchSpeed} <span className="text-xs font-normal text-pink-400/80">m/s</span>
            </span>
          </div>

          {/* Round Timer */}
          <div className={`flex flex-col items-center backdrop-blur-md px-5 py-2 rounded-xl shadow-lg min-w-[90px] border transition-colors ${
            timeLeft <= 10 
              ? 'bg-red-950/90 border-red-500/80 glow-red animate-pulse' 
              : 'bg-slate-900/85 border-slate-700/60'
          }`}>
            <span className="text-[10px] tracking-widest text-slate-400 font-bold uppercase flex items-center gap-1">
              <TimerIcon className="w-3 h-3" /> TIME
            </span>
            <span className={`font-orbitron font-black text-2xl ${timeLeft <= 10 ? 'text-red-400' : 'text-slate-100'}`}>
              {timeLeft}s
            </span>
          </div>
        </div>

        {/* Guard Pill & Audio Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Guard Pill */}
          <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border backdrop-blur-md font-orbitron text-xs font-bold transition-all ${
            guardStatus === 'guarded'
              ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300 glow-green'
              : guardStatus === 'striking'
              ? 'bg-amber-950/80 border-amber-500/60 text-amber-300'
              : 'bg-red-950/90 border-red-500 text-red-300 glow-red animate-bounce'
          }`}>
            <Shield className="w-4 h-4" />
            <span>{guardStatus === 'guarded' ? 'GUARD READY' : guardStatus === 'striking' ? 'STRIKING' : 'GUARD BROKEN!'}</span>
          </div>

          {/* Sound Mute Toggle */}
          <button
            onClick={toggleMute}
            className="p-2.5 bg-slate-900/85 hover:bg-slate-800 border border-slate-700 rounded-xl text-slate-300 hover:text-white transition shadow-lg cursor-pointer"
            title="Toggle Sound"
          >
            {isMuted ? <VolumeX className="w-5 h-5 text-red-400" /> : <Volume2 className="w-5 h-5 text-cyan-400" />}
          </button>
        </div>
      </header>

      {/* ======================================================== */}
      {/* GUARD WARNING ALARM BANNER (HANDS TO CHIN) */}
      {/* ======================================================== */}
      {guardStatus === 'warning' && gameState === 'playing' && (
        <div className="absolute top-24 z-30 flex items-center gap-3 bg-red-950/90 border-2 border-red-500 px-6 py-3 rounded-2xl shadow-2xl glow-red animate-pulse">
          <AlertTriangle className="w-8 h-8 text-red-400 animate-bounce" />
          <div>
            <h2 className="font-orbitron font-black text-lg text-red-200">
              RETURN HANDS TO GUARD!
            </h2>
            <p className="text-xs text-red-300/90">
              Protect your chin! Bring fists back to the bottom guard zones.
            </p>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* LOADING OVERLAY */}
      {/* ======================================================== */}
      {gameState === 'loading' && (
        <div className="absolute inset-0 z-40 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-center">
          <div className="relative w-20 h-20 mb-6">
            <div className="absolute inset-0 rounded-full border-4 border-cyan-500/20 border-t-cyan-400 animate-spin"></div>
            <div className="absolute inset-2 rounded-full border-4 border-magenta-500/20 border-b-magenta-400 animate-spin" style={{ animationDirection: 'reverse' }}></div>
            <Camera className="absolute inset-0 m-auto w-8 h-8 text-cyan-400 animate-pulse" />
          </div>
          <h2 className="font-orbitron text-2xl font-black text-cyan-300 mb-2 tracking-wider">
            PREPARING SPARRING RING
          </h2>
          <p className="text-slate-400 max-w-md text-sm font-mono animate-pulse">
            {loadingStatus}
          </p>
        </div>
      )}

      {/* ======================================================== */}
      {/* ERROR MODAL (CAMERA PERMISSION / MODEL LOAD ERROR) */}
      {/* ======================================================== */}
      {gameState === 'error' && (
        <div className="absolute inset-0 z-50 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-center">
          <div className="glass-panel border-red-500/50 p-8 rounded-2xl max-w-md shadow-2xl glow-red">
            <AlertTriangle className="w-14 h-14 text-red-500 mx-auto mb-4 animate-bounce" />
            <h2 className="font-orbitron text-2xl font-black text-red-400 mb-3">
              INITIALIZATION ERROR
            </h2>
            <p className="text-slate-300 text-sm mb-6 leading-relaxed">
              {errorMessage}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 bg-gradient-to-r from-red-600 to-pink-600 hover:from-red-500 hover:to-pink-500 rounded-xl font-orbitron font-bold text-white shadow-lg transition transform hover:scale-105 cursor-pointer"
            >
              RETRY CONNECTION
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* START / READY SCREEN */}
      {/* ======================================================== */}
      {gameState === 'ready' && (
        <div className="absolute inset-0 z-30 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
          <div className="glass-panel-glow p-8 rounded-3xl max-w-lg shadow-2xl">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-mono mb-4">
              <Sparkles className="w-4 h-4" /> WEBCAM TRACKING ACTIVE
            </div>
            
            <h2 className="font-orbitron text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-pink-400 to-yellow-400 mb-4 tracking-wider">
              READY TO SPARR
            </h2>

            <div className="space-y-3 text-left text-sm text-slate-300 bg-slate-900/60 p-4 rounded-xl border border-slate-800 mb-6">
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-bold">1.</span>
                <span>Punch floating zero-gravity targets with forward arm strikes.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-pink-400 font-bold">2.</span>
                <span>Keep your wrists and elbows in camera view.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold">3.</span>
                <span><strong>Guard Zone:</strong> After every punch, return both fists to your chin (bottom zones) to maintain combo!</span>
              </div>
            </div>

            <button
              onClick={startGame}
              className="w-full py-4 bg-gradient-to-r from-cyan-500 via-blue-600 to-magenta-500 hover:from-cyan-400 hover:to-pink-500 rounded-2xl font-orbitron font-extrabold text-xl text-white shadow-xl shadow-cyan-500/25 transition transform hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center gap-3"
            >
              <Play className="w-6 h-6 fill-white" />
              START ROUND (60s)
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* GAME OVER / ROUND SUMMARY MODAL */}
      {/* ======================================================== */}
      {gameState === 'gameover' && (
        <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-fade-in">
          <div className="glass-panel-glow p-8 rounded-3xl max-w-md w-full shadow-2xl border border-cyan-500/40">
            <Trophy className="w-16 h-16 text-yellow-400 mx-auto mb-3 animate-bounce" />
            <h2 className="font-orbitron text-3xl font-black text-white mb-1">
              ROUND COMPLETE!
            </h2>
            <p className="text-xs font-mono text-cyan-400 mb-6 tracking-widest uppercase">
              Sparring Workout Summary
            </p>

            {/* Performance Stats Grid */}
            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold uppercase">FINAL SCORE</span>
                <p className="font-orbitron font-black text-2xl text-cyan-300">{score}</p>
              </div>
              <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold uppercase">MAX COMBO</span>
                <p className="font-orbitron font-black text-2xl text-amber-300">{maxCombo}x</p>
              </div>
              <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold uppercase">TOTAL HITS</span>
                <p className="font-orbitron font-black text-2xl text-pink-300">{totalHits}</p>
              </div>
              <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold uppercase">TOP SPEED</span>
                <p className="font-orbitron font-black text-2xl text-emerald-300">{topSpeed.toFixed(1)} m/s</p>
              </div>
            </div>

            <button
              onClick={startGame}
              className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-pink-500 hover:from-cyan-400 hover:to-pink-400 rounded-xl font-orbitron font-extrabold text-lg text-white shadow-xl shadow-cyan-500/25 transition transform hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-5 h-5" />
              PLAY AGAIN
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

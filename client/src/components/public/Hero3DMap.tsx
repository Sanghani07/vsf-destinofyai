import { motion } from 'framer-motion';
import { MapPin, Navigation, ArrowUpRight } from 'lucide-react';

export function Hero3DMap() {
  return (
    <div className="relative w-full h-full overflow-visible flex items-center justify-center">
      {/* Background ambient glow */}
      <div className="absolute inset-0 bg-primary/10 blur-[100px] rounded-full" />
      
      <div 
        className="relative w-[180%] sm:w-[140%] max-w-[1000px] flex items-center justify-center"
        style={{ aspectRatio: '1000/600' }}
      >
        
        {/* Floating UI Card - Next Turn */}
        <motion.div 
          className="absolute z-30 top-[80%] sm:top-[70%] right-[5%] sm:right-auto sm:left-[45%] w-48 sm:w-56 rounded-xl border border-white/10 bg-black/50 p-3 sm:p-4 backdrop-blur-md shadow-2xl pointer-events-none"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: [0, -8, 0], opacity: 1 }}
          transition={{ 
            opacity: { delay: 1.5, duration: 0.8 },
            y: { delay: 1.5, repeat: Infinity, duration: 4, ease: "easeInOut" }
          }}
        >
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex h-8 w-8 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full gradient-teal text-primary-foreground shadow-[0_0_15px_rgba(34,211,238,0.5)]">
              <ArrowUpRight className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div>
              <p className="text-[10px] sm:text-xs text-muted-foreground">Next Turn</p>
              <p className="font-semibold text-white text-xs sm:text-sm">Right at Pharmacy</p>
            </div>
          </div>
        </motion.div>

        {/* Transform container for Isometric 3D effect */}
        <motion.div
          initial={{ rotateX: 65, rotateZ: -45, y: 150, opacity: 0 }}
          animate={{ rotateX: 65, rotateZ: -45, y: 0, opacity: 1 }}
          transition={{ duration: 1.5, ease: "easeOut" }}
          className="absolute inset-0 preserve-3d"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Base Grid / Floor */}
          <svg className="absolute inset-0 w-full h-full overflow-visible" viewBox="0 0 1000 600">
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
              </pattern>
              <linearGradient id="pathGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.8" />
                <stop offset="50%" stopColor="#0ea5e9" stopOpacity="1" />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.8" />
              </linearGradient>
              <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            
            {/* Floor base */}
            <rect width="100%" height="100%" fill="rgba(15,23,42,0.6)" rx="20" className="stroke-white/5" strokeWidth="2" />
            <rect width="100%" height="100%" fill="url(#grid)" />

            {/* Room blocks with 3D feel (stroke and fill) */}
            <g className="opacity-60">
              <rect x="200" y="100" width="150" height="150" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.1)" strokeWidth="2" rx="8" />
              <rect x="500" y="50" width="200" height="100" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.1)" strokeWidth="2" rx="8" />
              <rect x="150" y="350" width="250" height="150" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.1)" strokeWidth="2" rx="8" />
              <rect x="600" y="300" width="150" height="200" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.1)" strokeWidth="2" rx="8" />
            </g>
            
            {/* The Path Shadow */}
            <motion.path
              d="M 100 200 L 250 200 L 250 400 L 500 400 L 500 200 L 750 200"
              fill="none"
              stroke="rgba(0,0,0,0.5)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ transform: 'translate(0, 10px)' }}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 3, ease: "easeInOut", delay: 0.5 }}
            />

            {/* The Main Path */}
            <motion.path
              d="M 100 200 L 250 200 L 250 400 L 500 400 L 500 200 L 750 200"
              fill="none"
              stroke="url(#pathGradient)"
              strokeWidth="8"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter="url(#glow)"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 3, ease: "easeInOut", delay: 0.5 }}
            />

            {/* Path flow dashes */}
            <motion.path
              d="M 100 200 L 250 200 L 250 400 L 500 400 L 500 200 L 750 200"
              fill="none"
              stroke="rgba(255,255,255,0.8)"
              strokeWidth="2"
              strokeDasharray="4 16"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 3, ease: "easeInOut", delay: 0.5 }}
            />
          </svg>

          {/* Blue Dot following the path */}
          <motion.div
            className="absolute w-5 h-5 bg-white rounded-full shadow-[0_0_25px_rgba(255,255,255,1)] border-4 border-primary z-10"
            style={{ 
              x: '-50%', y: '-50%',
              left: '10%', top: '33.3%',
            }}
            animate={{
              left: ['10%', '25%', '25%', '50%', '50%', '75%'],
              top: ['33.3%', '33.3%', '66.6%', '66.6%', '33.3%', '33.3%'],
            }}
            transition={{ 
              duration: 8, 
              ease: "linear", 
              repeat: Infinity,
              repeatType: "loop",
              repeatDelay: 2
            }}
          />
        </motion.div>

        {/* Floating UI - Entrance Marker */}
        <motion.div 
          className="absolute z-20 top-[65%] sm:top-[65%] left-[9%] sm:left-[10%] pointer-events-none flex flex-col items-center"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.8, type: 'spring' }}
        >
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/20 text-primary shadow-[0_0_10px_rgba(34,211,238,0.2)]">
              <Navigation className="h-3.5 w-3.5" />
            </div>
            <p className="font-semibold text-white/90 text-sm drop-shadow-md pr-4">Entrance</p>
          </div>
        </motion.div>

        {/* Floating UI - Cardiology Marker */}
        <motion.div 
          className="absolute z-20 top-[18%] sm:top-[22%] right-[4%] sm:right-[18%] pointer-events-none flex flex-col items-center"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 3.5, type: 'spring' }}
        >
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full text-primary shadow-[0_0_15px_rgba(34,211,238,0.4)] bg-primary/10">
              <MapPin className="h-4 w-4" />
            </div>
            <p className="font-bold text-white text-sm drop-shadow-md">Cardiology</p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

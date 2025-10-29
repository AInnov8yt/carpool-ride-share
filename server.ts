import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import dotenv from 'dotenv';

import { connectDatabase } from './config/database';
import { UserRepository } from './repositories/UserRepository';
import { RideRepository } from './repositories/RideRepository';
import { BookingRepository } from './repositories/BookingRepository';
import { ChatRepository } from './repositories/ChatRepository';
import { RatingRepository } from './repositories/RatingRepository';
import { PaymentService } from './services/PaymentService';
import { NotificationService } from './services/NotificationService';
import { AdminService } from './services/AdminService';

import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import rideRoutes from './routes/rideRoutes';
import bookingRoutes from './routes/bookingRoutes';
import chatRoutes from './routes/chatRoutes';
import ratingRoutes from './routes/ratingRoutes';
import paymentRoutes from './routes/paymentRoutes';
import adminRoutes from './routes/adminRoutes';

dotenv.config();

const app = express();
const httpServer = new HttpServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: process.env.FRONTEND_ORIGIN || '*',
    methods: ['GET', 'POST'],
  },
});

// Middleware: Security headers
app.use(helmet());

// Middleware: CORS
app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || '*',
    credentials: true,
  })
);

// Middleware: Request logging
app.use(morgan('combined'));

// Middleware: Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', apiLimiter);

// Middleware: Compression
app.use(compression());

// Middleware: JSON parsing
app.use(express.json({ limit: '10mb' }));

// Middleware: URL-encoded parsing
app.use(express.urlencoded({ extended: true }));

// Middleware: Cookie parsing
app.use(cookieParser());

// Database connection
connectDatabase()
  .then(() => {
    console.log('Database connected successfully');
  })
  .catch((err) => {
    console.error('Database connection error:', err);
    process.exit(1);
  });

// JWT Authentication middleware
interface AuthRequest extends Request {
  user?: any;
}

const authenticateJWT = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization || req.cookies.token;
  if (!authHeader) {
    return res.status(401).json({ message: 'Authentication token missing' });
  }

  const token = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : authHeader;

  jwt.verify(token, process.env.JWT_SECRET || 'secret', (err, user) => {
    if (err) {
      return res.status(403).json({ message: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', authenticateJWT, userRoutes);
app.use('/api/rides', authenticateJWT, rideRoutes);
app.use('/api/bookings', authenticateJWT, bookingRoutes);
app.use('/api/chats', authenticateJWT, chatRoutes);
app.use('/api/ratings', authenticateJWT, ratingRoutes);
app.use('/api/payments', authenticateJWT, paymentRoutes);
app.use('/api/admin', authenticateJWT, adminRoutes);

// Health check endpoint
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Global error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal Server Error',
  });
});

// Real-time communication: Socket.IO setup
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error('Authentication token missing'));
  }
  jwt.verify(token, process.env.JWT_SECRET || 'secret', (err, user) => {
    if (err) {
      return next(new Error('Invalid or expired token'));
    }
    (socket as any).user = user;
    next();
  });
});

io.on('connection', (socket: Socket) => {
  const user = (socket as any).user;
  console.log(`User connected: ${user.id}`);

  // Join user-specific room for private messages and notifications
  socket.join(user.id);

  // Handle joining ride rooms for real-time ride tracking and chat
  socket.on('joinRideRoom', (rideId: string) => {
    socket.join(`ride_${rideId}`);
  });

  // Handle leaving ride rooms
  socket.on('leaveRideRoom', (rideId: string) => {
    socket.leave(`ride_${rideId}`);
  });

  // Handle chat messages
  socket.on('sendMessage', async (data: { rideId: string; message: string }) => {
    try {
      const chatRepo = new ChatRepository();
      const savedMessage = await chatRepo.saveMessage({
        rideId: data.rideId,
        senderId: user.id,
        message: data.message,
        timestamp: new Date(),
      });
      io.to(`ride_${data.rideId}`).emit('newMessage', savedMessage);
    } catch (error) {
      console.error('Error saving chat message:', error);
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log(`User disconnected: ${user.id}`);
  });
});

// Start server
const PORT = process.env.PORT || 4000;
httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

export { app, httpServer, io };
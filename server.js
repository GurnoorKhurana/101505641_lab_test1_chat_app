const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const path = require('path');

const userRoutes = require('./routes/userRoutes');
const GroupMessage = require('./models/GroupMessage');
const PrivateMessage = require('./models/PrivateMessage');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'view')));

// Routes
app.use('/api/users', userRoutes);

// Serve HTML pages
app.get('/', (req, res) => {
    res.redirect('/login.html');
});

// MongoDB Connection
const MONGO_URI = 'mongodb+srv://FireChicken:Admin@cluster0.yhy6aff.mongodb.net/chat_app?appName=Cluster0';

mongoose.connect(MONGO_URI)
    .then(() => console.log('MongoDB connected successfully'))
    .catch(err => console.error('MongoDB connection error:', err));

// Track users in rooms
const roomUsers = {};

// Socket.io
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    // Join room
    socket.on('joinRoom', async ({ username, room }) => {
        socket.join(room);
        socket.username = username;
        socket.room = room;

        // Track user in room
        if (!roomUsers[room]) {
            roomUsers[room] = [];
        }
        if (!roomUsers[room].includes(username)) {
            roomUsers[room].push(username);
        }

        // Send welcome message to the user
        socket.emit('message', {
            from_user: 'Chat App Bot',
            message: 'Welcome to chat app :)',
            date_sent: new Date().toLocaleString('en-US', {
                hour: '2-digit', minute: '2-digit', hour12: true
            })
        });

        // Broadcast to room that user has joined
        socket.to(room).emit('message', {
            from_user: 'Chat App Bot',
            message: `${username} has joined the chat`,
            date_sent: new Date().toLocaleString('en-US', {
                hour: '2-digit', minute: '2-digit', hour12: true
            })
        });

        // Send room users list
        io.to(room).emit('roomUsers', {
            room,
            users: roomUsers[room]
        });

        // Load previous messages for this room
        try {
            const messages = await GroupMessage.find({ room }).sort({ _id: 1 }).limit(50);
            socket.emit('loadMessages', messages);
        } catch (err) {
            console.error('Error loading messages:', err);
        }
    });

    // Room message
    socket.on('chatMessage', async ({ username, room, message }) => {
        try {
            const msg = new GroupMessage({
                from_user: username,
                room,
                message
            });
            await msg.save();

            io.to(room).emit('message', {
                from_user: username,
                message,
                date_sent: msg.date_sent
            });
        } catch (err) {
            console.error('Error saving message:', err);
        }
    });

    // Private message
    socket.on('privateMessage', async ({ from_user, to_user, message }) => {
        try {
            const msg = new PrivateMessage({
                from_user,
                to_user,
                message
            });
            await msg.save();

            // Find the target user's socket
            const sockets = await io.fetchSockets();
            for (const s of sockets) {
                if (s.username === to_user) {
                    s.emit('privateMessage', {
                        from_user,
                        to_user,
                        message,
                        date_sent: msg.date_sent
                    });
                }
            }
            // Also send back to sender
            socket.emit('privateMessage', {
                from_user,
                to_user,
                message,
                date_sent: msg.date_sent
            });
        } catch (err) {
            console.error('Error saving private message:', err);
        }
    });

    // Typing indicator
    socket.on('typing', ({ username, room }) => {
        socket.to(room).emit('typing', { username });
    });

    // Stop typing
    socket.on('stopTyping', ({ room }) => {
        socket.to(room).emit('stopTyping');
    });

    // Leave room
    socket.on('leaveRoom', ({ username, room }) => {
        socket.leave(room);

        // Remove user from tracking
        if (roomUsers[room]) {
            roomUsers[room] = roomUsers[room].filter(u => u !== username);
        }

        // Broadcast that user left
        io.to(room).emit('message', {
            from_user: 'Chat App Bot',
            message: `${username} has left the chat`,
            date_sent: new Date().toLocaleString('en-US', {
                hour: '2-digit', minute: '2-digit', hour12: true
            })
        });

        // Update room users list
        io.to(room).emit('roomUsers', {
            room,
            users: roomUsers[room] || []
        });
    });

    // Disconnect
    socket.on('disconnect', () => {
        if (socket.username && socket.room) {
            const { username, room } = socket;

            if (roomUsers[room]) {
                roomUsers[room] = roomUsers[room].filter(u => u !== username);
            }

            io.to(room).emit('message', {
                from_user: 'Chat App Bot',
                message: `${username} has left the chat`,
                date_sent: new Date().toLocaleString('en-US', {
                    hour: '2-digit', minute: '2-digit', hour12: true
                })
            });

            io.to(room).emit('roomUsers', {
                room,
                users: roomUsers[room] || []
            });
        }
        console.log('User disconnected:', socket.id);
    });
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

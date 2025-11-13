// ========== backend/package.json ==========
{
  "name": "resume-analyzer-backend",
  "version": "1.0.0",
  "main": "src/server.js",
  "scripts": {
    "start": "node src/server.js",
    "dev": "nodemon src/server.js"
  },
  "dependencies": {
    "axios": "^1.5.0",
    "bcryptjs": "^2.4.3",
    "cors": "^2.8.5",
    "dotenv": "^16.0.0",
    "express": "^4.18.2",
    "jsonwebtoken": "^9.0.0",
    "mongoose": "^7.0.0",
    "multer": "^1.4.5-lts.1",
    "pdf-parse": "^1.1.1",
    "aws-sdk": "^2.1370.0"
  },
  "devDependencies": {
    "nodemon": "^2.0.22"
  }
}

// ========== backend/.env.example ==========
PORT=4000
MONGO_URI=mongodb+srv://<user>:<pass>@cluster.mongodb.net/resume_analyzer
JWT_SECRET=your_jwt_secret_here
OPENAI_API_KEY=sk-...
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
S3_BUCKET_NAME=your-bucket
S3_REGION=us-east-1
USE_S3=false

// ========== backend/src/server.js ==========
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json());

// uploads folder
const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);
app.use('/uploads', express.static(uploadsDir));

// connect database
connectDB(process.env.MONGO_URI);

// routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/resumes', require('./routes/resumes'));

app.listen(process.env.PORT || 4000, () => {
  console.log(`Backend running on port ${process.env.PORT}`);
});

// ========== backend/src/config/db.js ==========
const mongoose = require('mongoose');

async function connectDB(uri) {
  try {
    await mongoose.connect(uri);
    console.log('MongoDB Connected');
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
module.exports = connectDB;

// ========== backend/src/models/User.js ==========
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  passwordHash: String,
  role: { type: String, enum: ['hr', 'admin'], default: 'hr' }
});

userSchema.methods.verifyPassword = function (password) {
  return bcrypt.compare(password, this.passwordHash);
};

module.exports = mongoose.model('User', userSchema);

// ========== backend/src/models/Resume.js ==========
const mongoose = require('mongoose');

const resumeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    filename: String,
    s3Key: String,
    text: String,
    parsed: { type: Object, default: {} },
    score: Number,
    status: {
      type: String,
      enum: ['processed', 'pending', 'failed'],
      default: 'pending'
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Resume', resumeSchema);

// ========== backend/src/middleware/auth.js ==========
const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async function (req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'No token' });

  const token = header.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = await User.findById(decoded.id).select('-passwordHash');
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// ========== backend/src/routes/auth.js ==========
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

router.post('/register', async (req, res) => {
  const { name, email, password, role } = req.body;

  const hash = await bcrypt.hash(password, 10);
  const user = new User({ name, email, passwordHash: hash, role });

  await user.save();

  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET);
  res.json({ token, user });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email });
  if (!user) return res.status(400).json({ error: 'Invalid email' });

  const ok = await user.verifyPassword(password);
  if (!ok) return res.status(400).json({ error: 'Invalid password' });

  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET);
  res.json({ token, user });
});

module.exports = router;

// ========== backend/src/routes/resumes.js ==========
const express = require('express');
const router = express.Router();
const multer = require('multer');
const pdfParse = require('pdf-parse');
const fs = require('fs');
const auth = require('../middleware/auth');
const Resume = require('../models/Resume');
const storage = require('../services/storage');
const aiParser = require('../services/aiParser');
const score = require('../utils/score');

const upload = multer({ dest: 'uploads/' });

router.post('/upload', auth, upload.single('resume'), async (req, res) => {
  const file = req.file;

  const text = file.mimetype === 'application/pdf'
    ? (await pdfParse(fs.readFileSync(file.path))).text
    : fs.readFileSync(file.path, 'utf8');

  const uploaded = await storage.upload(file);

  let resume = new Resume({
    user: req.user._id,
    filename: file.originalname,
    s3Key: uploaded.key,
    text
  });

  const parsed = await aiParser.parseResumeText(text);
  resume.parsed = parsed;
  resume.score = score(parsed);
  resume.status = 'processed';

  await resume.save();
  res.json({ resume });
});

router.get('/', auth, async (req, res) => {
  const resumes = await Resume.find().populate('user');
  res.json({ resumes });
});

router.get('/:id', auth, async (req, res) => {
  const resume = await Resume.findById(req.params.id).populate('user');
  res.json({ resume });
});

module.exports = router;

// ========== backend/src/services/storage.js ==========
const fs2 = require('fs');

module.exports = {
  upload: async (file) => {
    return { key: file.filename, url: `/uploads/${file.filename}` };
  }
};

// ========== backend/src/services/aiParser.js ==========
const axios2 = require('axios');

module.exports = {
  parseResumeText: async (text) => {
    const resp = await axios2.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'Extract resume JSON data' },
          { role: 'user', content: text }
        ]
      },
      { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } }
    );

    return JSON.parse(resp.data.choices[0].message.content);
  }
};

// ========== backend/src/utils/score.js ==========
module.exports = function (parsed) {
  let score = 50;
  score += (parsed.skills?.length || 0) * 2;
  return Math.min(100, score);
};
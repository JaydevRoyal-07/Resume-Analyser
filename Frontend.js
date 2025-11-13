// ========== frontend/package.json ==========
{
  "name": "resume-analyzer-frontend",
  "version": "1.0.0",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "axios": "^1.5.0",
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "react-router-dom": "^6.11.2"
  },
  "devDependencies": {
    "vite": "^5.0.0"
  }
}

// ========== frontend/index.html ==========
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>AI Resume Analyzer</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>

// ========== frontend/vite.config.js ==========
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 }
});

// ========== frontend/src/main.jsx ==========
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import App from "./App";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import ResumeView from "./pages/ResumeView";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<App />}>
        <Route index element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="resume/:id" element={<ResumeView />} />
      </Route>
    </Routes>
  </BrowserRouter>
);

// ========== frontend/src/App.jsx ==========
import React from "react";
import { Outlet, Link, useNavigate } from "react-router-dom";

export default function App() {
  const nav = useNavigate();
  return (
    <div>
      <nav>
        <Link to="/dashboard">Dashboard</Link> |{" "}
        <Link to="/">Login</Link>{" "}
        <button
          onClick={() => {
            localStorage.removeItem("token");
            nav("/");
          }}
        >
          Logout
        </button>
      </nav>
      <Outlet />
    </div>
  );
}

// ========== frontend/src/services/api.js ==========
import axios from "axios";

const API_BASE = "http://localhost:4000/api";

function authHeader() {
  const t = localStorage.getItem("token");
  return t ? { Authorization: `Bearer ${t}` } : {};
}

export const api = {
  register: (d) => axios.post(`${API_BASE}/auth/register`, d),
  login: (d) => axios.post(`${API_BASE}/auth/login`, d),
  uploadResume: (fd) =>
    axios.post(`${API_BASE}/resumes/upload`, fd, {
      headers: { ...authHeader(), "Content-Type": "multipart/form-data" }
    }),
  listResumes: () =>
    axios.get(`${API_BASE}/resumes`, { headers: authHeader() }),
  getResume: (id) =>
    axios.get(`${API_BASE}/resumes/${id}`, { headers: authHeader() })
};

// ========== frontend/src/pages/Login.jsx ==========
import React, { useState } from "react";
import { api } from "../services/api";
import { Link, useNavigate } from "react-router-dom";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const nav = useNavigate();

  const doLogin = async (e) => {
    e.preventDefault();
    const { data } = await api.login({ email, password });
    localStorage.setItem("token", data.token);
    nav("/dashboard");
  };

  return (
    <form onSubmit={doLogin}>
      <h2>Login</h2>
      <input placeholder="Email" onChange={(e) => setEmail(e.target.value)} />
      <input
        placeholder="Password"
        type="password"
        onChange={(e) => setPassword(e.target.value)}
      />
      <button>Login</button>
      <p>
        No account? <Link to="/register">Register</Link>
      </p>
    </form>
  );
}

// ========== frontend/src/pages/Register.jsx ==========
import React, { useState } from "react";
import { api } from "../services/api";
import { useNavigate } from "react-router-dom";

export default function Register() {
  const nav = useNavigate();
  const [name, setName] = useState("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const doRegister = async (e) => {
    e.preventDefault();
    const { data } = await api.register({ name, email, password });
    localStorage.setItem("token", data.token);
    nav("/dashboard");
  };

  return (
    <form onSubmit={doRegister}>
      <h2>Register</h2>
      <input placeholder="Name" onChange={(e) => setName(e.target.value)} />
      <input placeholder="Email" onChange={(e) => setEmail(e.target.value)} />
      <input
        placeholder="Password"
        type="password"
        onChange={(e) => setPassword(e.target.value)}
      />
      <button>Register</button>
    </form>
  );
}

// ========== frontend/src/pages/Dashboard.jsx ==========
import React, { useEffect, useState } from "react";
import { api } from "../services/api";
import { Link } from "react-router-dom";

export default function Dashboard() {
  const [file, setFile] = useState(null);
  const [resumes, setResumes] = useState([]);

  const load = async () => {
    const { data } = await api.listResumes();
    setResumes(data.resumes);
  };

  useEffect(() => {
    load();
  }, []);

  const upload = async (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append("resume", file);
    await api.uploadResume(fd);
    setFile(null);
    load();
  };

  return (
    <div>
      <h2>Dashboard</h2>
      <form onSubmit={upload}>
        <input type="file" onChange={(e) => setFile(e.target.files[0])} />
        <button>Upload</button>
      </form>

      <h3>Resumes</h3>
      <table border="1">
        <tbody>
          {resumes.map((r) => (
            <tr key={r._id}>
              <td>{r.filename}</td>
              <td>{r.score}</td>
              <td>{r.status}</td>
              <td>
                <Link to={`/resume/${r._id}`}>View</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ========== frontend/src/pages/ResumeView.jsx ==========
import React, { useEffect, useState } from "react";
import { api } from "../services/api";
import { useParams } from "react-router-dom";

export default function ResumeView() {
  const { id } = useParams();
  const [resume, setResume] = useState(null);

  useEffect(() => {
    api.getResume(id).then((res) => setResume(res.data.resume));
  }, []);

  if (!resume) return <div>Loading...</div>;

  return (
    <div>
      <h2>{resume.filename}</h2>
      <pre>{JSON.stringify(resume.parsed, null, 2)}</pre>
      <h3>Extracted Text</h3>
      <pre>{resume.text}</pre>
    </div>
  );
}
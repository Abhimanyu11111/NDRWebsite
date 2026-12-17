import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // A signed-in user (not an admin) opening an admin page gets 403 from every
    // admin API: send them to the admin sign-in instead of an empty admin shell.
    if (
      error.response?.status === 403 &&
      window.location.pathname.startsWith("/admin") &&
      /admin access denied/i.test(error.response?.data?.message || "")
    ) {
      window.location.replace("/admin/login");
      return Promise.reject(error);
    }
    if (error.response?.status === 401) {
      localStorage.removeItem("token");
      localStorage.removeItem("refreshToken");
      localStorage.removeItem("admin");
      localStorage.removeItem("user");
      sessionStorage.clear();
      const isAdminPath = window.location.pathname.startsWith("/admin");
      window.location.replace(isAdminPath ? "/admin/login" : "/login");
    }
    return Promise.reject(error);
  }
);

export default api;

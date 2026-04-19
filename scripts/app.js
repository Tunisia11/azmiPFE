// scripts/app.js

const app = {
    init: () => {
        // Setup initial view
        app.showView('public-view');
        
        // Setup sidebar navigation
        document.querySelectorAll('.side-nav a').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                document.querySelectorAll('.side-nav a').forEach(l => l.classList.remove('active'));
                e.currentTarget.classList.add('active');
                
                ui.currentAdminTab = e.currentTarget.dataset.tab;
                ui.renderAdminTable();
            });
        });

        // Setup login form
        document.getElementById('login-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const u = document.getElementById('username').value;
            const p = document.getElementById('password').value;
            
            if(u === 'admin' && p === 'admin') {
                app.hideLogin();
                app.showView('admin-view');
                ui.renderAdminTable();
                e.target.reset();
                document.getElementById('login-error').innerText = '';
            } else {
                document.getElementById('login-error').innerText = 'Invalid credentials. Use admin / admin.';
            }
        });
    },

    showView: (viewId) => {
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        document.getElementById(viewId).classList.add('active');
    },

    showLogin: () => {
        document.getElementById('login-modal').classList.add('open');
    },

    hideLogin: () => {
        document.getElementById('login-modal').classList.remove('open');
    },

    logout: () => {
        app.showView('public-view');
    }
};

document.addEventListener('DOMContentLoaded', app.init);

// scripts/ui.js

const ui = {
    renderPills: () => {
        const container = document.getElementById('category-pills');
        container.innerHTML = '';
        window.appData.categories.forEach((cat, index) => {
            const btn = document.createElement('button');
            btn.className = `pill ${index === 0 ? 'active' : ''}`;
            btn.innerText = cat;
            btn.onclick = () => {
                document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
                btn.classList.add('active');
                // Could add filtering logic here
            };
            container.appendChild(btn);
        });
    },

    renderProducts: () => {
        const container = document.getElementById('product-grid');
        container.innerHTML = window.appData.products.map(p => `
            <div class="product-card">
                <div class="product-image" style="background-image: url('${p.image}')"></div>
                <div class="product-info">
                    <span class="category-tag">${p.category}</span>
                    <h3>${p.name}</h3>
                    <p class="price">${p.price}</p>
                </div>
            </div>
        `).join('');
    },

    // Admin rendering
    currentAdminTab: 'products',
    
    renderAdminTable: () => {
        const thead = document.querySelector('.data-table thead');
        const tbody = document.getElementById('dash-table-body');
        const title = document.getElementById('dash-title');

        if (ui.currentAdminTab === 'products') {
            title.innerText = 'Products Management';
            thead.innerHTML = `<tr><th>Image</th><th>Name</th><th>Category</th><th>Price</th><th>Actions</th></tr>`;
            tbody.innerHTML = window.appData.products.map(p => `
                <tr>
                    <td><img src="${p.image}" alt="${p.name}" class="table-img"></td>
                    <td>${p.name}</td>
                    <td>${p.category}</td>
                    <td>${p.price}</td>
                    <td><button class="icon-btn danger" onclick="ui.deleteItem('products', ${p.id})"><i class="ph ph-trash"></i></button></td>
                </tr>
            `).join('');
        } else {
            title.innerText = 'Suppliers Management';
            thead.innerHTML = `<tr><th>Name</th><th>Material</th><th>Contact</th><th>Status</th><th>Actions</th></tr>`;
            tbody.innerHTML = window.appData.suppliers.map(s => `
                <tr>
                    <td>${s.name}</td>
                    <td>${s.material}</td>
                    <td>${s.contact}</td>
                    <td><span class="status ${s.status.toLowerCase()}">${s.status}</span></td>
                    <td><button class="icon-btn danger" onclick="ui.deleteItem('suppliers', ${s.id})"><i class="ph ph-trash"></i></button></td>
                </tr>
            `).join('');
        }
    },

    deleteItem: (type, id) => {
        if(confirm('Are you sure you want to delete this item?')) {
            if(type === 'products') window.appData.products = window.appData.products.filter(p => p.id !== id);
            if(type === 'suppliers') window.appData.suppliers = window.appData.suppliers.filter(s => s.id !== id);
            ui.renderAdminTable();
            if(type === 'products') ui.renderProducts();
        }
    },

    showAddModal: () => {
        const modal = document.getElementById('add-modal');
        const formTitle = document.getElementById('form-title');
        const form = document.getElementById('add-form');

        if (ui.currentAdminTab === 'products') {
            formTitle.innerText = 'Add New Product';
            form.innerHTML = `
                <div class="form-group">
                    <label>Product Name</label>
                    <input type="text" id="add-name" required>
                </div>
                <div class="form-group">
                    <label>Category</label>
                    <select id="add-category" required>
                        ${window.appData.categories.filter(c => c !== 'All').map(c => `<option value="${c}">${c}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label>Price</label>
                    <input type="text" id="add-price" placeholder="$0.00" required>
                </div>
                
                <div class="form-group">
                    <label>Product Image</label>
                    <div class="upload-container">
                        <input type="text" id="add-image-url" placeholder="Paste Image URL here..." style="margin-bottom: 10px;">
                        <span class="or-divider">OR</span>
                        <input type="file" id="add-image-file" accept="image/*" class="file-input">
                    </div>
                </div>
                
                <button type="submit" class="btn-primary full-width">Save Product</button>
            `;
        } else {
            formTitle.innerText = 'Add New Supplier';
            form.innerHTML = `
                <div class="form-group">
                    <label>Supplier Name</label>
                    <input type="text" id="add-name" required>
                </div>
                <div class="form-group">
                    <label>Material / Provided Goods</label>
                    <input type="text" id="add-material" required>
                </div>
                <div class="form-group">
                    <label>Contact Email</label>
                    <input type="email" id="add-contact" required>
                </div>
                <button type="submit" class="btn-primary full-width">Save Supplier</button>
            `;
        }
        
        modal.classList.add('open');

        form.onsubmit = async (e) => {
            e.preventDefault();
            if (ui.currentAdminTab === 'products') {
                let imageUrl = document.getElementById('add-image-url').value;
                const fileInput = document.getElementById('add-image-file');

                // Read file asynchronously if provided
                if (fileInput.files && fileInput.files[0]) {
                    imageUrl = await new Promise((resolve) => {
                        const reader = new FileReader();
                        reader.onload = (ev) => resolve(ev.target.result);
                        reader.readAsDataURL(fileInput.files[0]);
                    });
                }

                if (!imageUrl) {
                    imageUrl = 'https://images.unsplash.com/photo-1541888085-3ce3eddf13cb?auto=format&fit=crop&q=80&w=800'; // fallback
                }

                window.appData.products.push({
                    id: Date.now(),
                    name: document.getElementById('add-name').value,
                    category: document.getElementById('add-category').value,
                    price: document.getElementById('add-price').value,
                    image: imageUrl
                });
                ui.renderProducts();
            } else {
                window.appData.suppliers.push({
                    id: Date.now(),
                    name: document.getElementById('add-name').value,
                    material: document.getElementById('add-material').value,
                    contact: document.getElementById('add-contact').value,
                    status: 'Active'
                });
            }
            ui.renderAdminTable();
            ui.hideAddModal();
        };
    },

    hideAddModal: () => {
        document.getElementById('add-modal').classList.remove('open');
    }
};

document.addEventListener('DOMContentLoaded', () => {
    ui.renderPills();
    ui.renderProducts();
});

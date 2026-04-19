// scripts/data.js
const mockProducts = [
    { id: 1, name: "Casement Window", category: "Casement", price: "$450", image: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&q=80&w=800" },
    { id: 2, name: "Bi-Fold Door", category: "Folding", price: "$1200", image: "https://images.unsplash.com/photo-1540932239986-30128078f3c5?auto=format&fit=crop&q=80&w=800" },
    { id: 3, name: "Sliding Patio Door", category: "Sliding", price: "$850", image: "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&q=80&w=800" },
    { id: 4, name: "Curtain Wall System", category: "Curtain Walls", price: "$2500", image: "https://images.unsplash.com/photo-1541888085-3ce3eddf13cb?auto=format&fit=crop&q=80&w=800" }
];

const mockSuppliers = [
    { id: 1, name: "AluCore Metals", material: "Raw Aluminum", contact: "contact@alucore.com", status: "Active" },
    { id: 2, name: "ClearView Glass", material: "Tempered Glass", contact: "sales@clearview.com", status: "Active" },
    { id: 3, name: "DuraHardware", material: "Handles & Hinges", contact: "support@durahw.com", status: "Inactive" }
];

const categories = ["All", "Sliding", "Casement", "Folding", "Curtain Walls", "Louvers", "Pivot Doors"];

window.appData = {
    products: [...mockProducts],
    suppliers: [...mockSuppliers],
    categories: [...categories]
};

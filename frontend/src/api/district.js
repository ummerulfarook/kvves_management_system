import api from './axios'

// District Activities
export const getDistrictActivities = (params) => api.get('/district-activities/', { params })
export const getDistrictActivity = (id) => api.get(`/district-activities/${id}/`)
export const createDistrictActivity = (data) => api.post('/district-activities/', data)
export const updateDistrictActivity = (id, data) => api.patch(`/district-activities/${id}/`, data)
export const deleteDistrictActivity = (id) => api.delete(`/district-activities/${id}/`)

// District Schemes
export const getDistrictSchemes = (params) => api.get('/district-schemes/', { params })
export const getDistrictScheme = (id) => api.get(`/district-schemes/${id}/`)
export const createDistrictScheme = (data) => api.post('/district-schemes/', data)
export const updateDistrictScheme = (id, data) => api.patch(`/district-schemes/${id}/`, data)
export const deleteDistrictScheme = (id) => api.delete(`/district-schemes/${id}/`)

// District Income / Commission & Expenses
export const getDistrictTransactions = (params) => api.get('/district-transactions/', { params })
export const getDistrictTransaction = (id) => api.get(`/district-transactions/${id}/`)
export const createDistrictTransaction = (data) => api.post('/district-transactions/', data)
export const updateDistrictTransaction = (id, data) => api.patch(`/district-transactions/${id}/`, data)
export const deleteDistrictTransaction = (id) => api.delete(`/district-transactions/${id}/`)

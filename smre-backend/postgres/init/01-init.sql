-- Habilitar extensión PostGIS para datos geoespaciales (puntos GPS, rutas, recintos)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS postgis_topology;

-- Base de datos independiente para Keycloak (autenticación)
CREATE DATABASE keycloak_db;
